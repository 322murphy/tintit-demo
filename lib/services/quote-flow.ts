import { and, asc, eq, inArray, ne } from "drizzle-orm";
import type { Db, DbOrTx } from "@/lib/db";
import { appointments, customers, estimateOptions, estimates, filmProducts, invoices, jobs, leads, locations, properties, vehicleClasses, vehicles } from "@/lib/db/schema";
import { findDiscount, listAddons, listFilms, listPackages, listVehicleClasses, loadAutoCatalog } from "./catalog";
import { priceAutomotive } from "@/lib/pricing/automotive";
import { COVERAGE_CONFLICTS, FILM_TECHNOLOGY_LABELS, FILM_TECHNOLOGY_NOTES, isCoverageKey, type CoverageKey } from "@/lib/catalog/coverage";
import { getSetting } from "@/lib/settings";
import { captureLead, findOrCreateCustomer } from "./customers";
import { createAutomotiveEstimate } from "./estimates";
import { emitEvent } from "./automation";
import { notify } from "./core";
import { recordInbound } from "./messaging";
import { issueToken, resolveToken } from "@/lib/auth/tokens";
import { ACTIVE_APPOINTMENT, getAvailability } from "./booking";
import { balanceOf } from "./billing";
import { addDaysToKey, formatInTz, zonedDateKey } from "@/lib/dates";
import { badRequest } from "@/lib/errors";
import { vehicleLabel } from "@/lib/utils";

const first = <T>(rows: T[]): T | null => rows[0] ?? null;

/* ─────────────────────────────── Instant quote ─────────────────────────────── */

const SPEC_LABELS: Record<string, string> = {
  uvRejectionPct: "UV rejection",
  irRejectionPct: "IR rejection",
  tserPct: "Total solar energy rejected",
  glareReductionPct: "Glare reduction",
  vlrPct: "Visible light reflectance",
};

/** Everything the public quote wizard needs, safe to send to the browser. */
export async function quoteCatalog(db: DbOrTx, orgId: string) {
  const classes = await listVehicleClasses(db, orgId);
  const films = await listFilms(db, orgId, "automotive");
  const pkgs = await listPackages(db, orgId);
  const addons = await listAddons(db, orgId);
  const locs = await db.select().from(locations).where(and(eq(locations.orgId, orgId), eq(locations.isActive, true))).orderBy(asc(locations.name));
  const company = await getSetting(db, orgId, "company");
  return {
    vehicleClasses: classes.map((c) => ({ id: c.id, key: c.key, name: c.name, description: c.description, requiresManualReview: c.requiresManualReview })),
    films: films.map((f) => ({
      id: f.id,
      name: f.name,
      tier: f.tier,
      technology: f.technology,
      technologyLabel: FILM_TECHNOLOGY_LABELS[f.technology] ?? f.technology,
      technologyNote: FILM_TECHNOLOGY_NOTES[f.technology] ?? null,
      vltOptions: [...f.vltOptions].sort((a, b) => b - a),
      warrantyLabel: f.warrantyLabel,
      description: f.description,
      specs: f.specVerified
        ? Object.entries(f.specs)
            .filter(([, v]) => typeof v === "number")
            .map(([k, v]) => ({ label: SPEC_LABELS[k] ?? k, value: `${v}%` }))
        : null,
      specSource: f.specVerified ? f.specSource : null,
    })),
    packages: pkgs.filter((p) => p.coverageKeys.length && p.coverageKeys.every(isCoverageKey)).map((p) => ({ id: p.id, name: p.name, description: p.description, coverageKeys: p.coverageKeys as CoverageKey[], discountCents: p.discountCents, isFeatured: p.isFeatured })),
    addons: addons.map((a) => ({ id: a.id, name: a.name, description: a.shortDescription, priceCents: a.flatPriceCents, durationMin: a.durationMin })),
    locations: locs.map((l) => ({ id: l.id, name: l.name, city: l.city, state: l.state })),
    company: { name: company.name, phone: company.phone, email: company.email },
  };
}

export type QuoteCatalog = Awaited<ReturnType<typeof quoteCatalog>>;

export type QuoteSelection = {
  vehicleClassId: string;
  locationId: string;
  coverage: CoverageKey[];
  removal: CoverageKey[];
  addonIds: string[];
  vlt: number | null;
  discountCode?: string | null;
};

export type FilmQuote = {
  filmId: string;
  ok: boolean;
  unavailableReason: string | null;
  lines: { kind: string; description: string; totalCents: number }[];
  subtotalCents: number;
  discountCents: number;
  packageSavingsCents: number;
  promoCents: number;
  taxCents: number;
  totalCents: number;
  depositCents: number;
  durationMin: number;
  appliedPackage: string | null;
  warnings: string[];
};

export type QuotePreview = {
  requiresReview: boolean;
  reviewReasons: string[];
  films: FilmQuote[];
  promo: { code: string; recognized: boolean } | null;
};

function cleanCoverage(keys: CoverageKey[]) {
  let out = Array.from(new Set(keys.filter(isCoverageKey)));
  for (const [a, b] of COVERAGE_CONFLICTS) if (out.includes(a) && out.includes(b)) out = out.filter((k) => k !== b);
  return out;
}

/** Authoritative server-side pricing for every active automotive film. */
export async function previewAutoQuote(db: DbOrTx, orgId: string, sel: QuoteSelection): Promise<QuotePreview> {
  const cls = first(await db.select().from(vehicleClasses).where(and(eq(vehicleClasses.orgId, orgId), eq(vehicleClasses.id, sel.vehicleClassId))).limit(1));
  if (!cls) throw badRequest("Choose a vehicle type.");
  const films = await listFilms(db, orgId, "automotive");
  const code = sel.discountCode?.trim().toUpperCase() || null;
  const discount = code ? await findDiscount(db, orgId, code) : null;
  const input = { coverage: cleanCoverage(sel.coverage), removal: Array.from(new Set(sel.removal.filter(isCoverageKey))), vlt: sel.vlt, addonIds: sel.addonIds };
  const out: FilmQuote[] = [];
  const reviewReasons = new Set<string>();
  for (const f of films) {
    const cat = await loadAutoCatalog(db, orgId, { vehicleClassId: cls.id, filmId: f.id, locationId: sel.locationId, discountCode: discount ? code : null });
    const r = priceAutomotive(input, cat);
    if (!r.ok && r.manualReview.required) r.manualReview.reasons.forEach((x) => reviewReasons.add(x));
    const discountLines = r.lines.filter((l) => l.kind === "discount");
    out.push({
      filmId: f.id,
      ok: r.ok,
      unavailableReason: r.ok ? null : (r.manualReview.reasons[0] ?? "Not available for this selection."),
      lines: r.lines.map((l) => ({ kind: l.kind, description: l.description, totalCents: l.totalCents })),
      subtotalCents: r.subtotalCents,
      discountCents: r.discountCents,
      packageSavingsCents: -discountLines.filter((l) => l.description.endsWith("package savings")).reduce((s, l) => s + l.totalCents, 0),
      promoCents: -discountLines.filter((l) => l.description.startsWith("Promo ")).reduce((s, l) => s + l.totalCents, 0),
      taxCents: r.taxCents,
      totalCents: r.totalCents,
      depositCents: r.depositCents,
      durationMin: r.durationMin,
      appliedPackage: r.appliedPackage,
      warnings: r.warnings,
    });
  }
  return {
    requiresReview: cls.requiresManualReview || (out.length > 0 && out.every((f) => !f.ok) && reviewReasons.size > 0),
    reviewReasons: Array.from(reviewReasons),
    films: out,
    promo: code ? { code, recognized: Boolean(discount) } : null,
  };
}

export type InstantQuoteInput = {
  contact: { firstName: string; lastName: string; email: string; phone: string; marketingEmailOptIn: boolean; marketingSmsOptIn: boolean };
  vehicle: { year: number | null; make: string; model: string; vin: string | null };
  selection: QuoteSelection;
  filmId: string | null;
  utm: Record<string, string>;
  referralCode: string | null;
};

/**
 * Customer → vehicle → lead → estimate (all automotive films that offer the
 * chosen shade) → delivery token, in one transaction. Instant quotes are
 * "sent" on screen; vehicles that need a specialist stay in draft for review.
 */
export async function createInstantQuote(db: Db, orgId: string, input: InstantQuoteInput, meta: { ip: string | null }) {
  return db.transaction(async (tx) => {
    const cls = first(await tx.select().from(vehicleClasses).where(and(eq(vehicleClasses.orgId, orgId), eq(vehicleClasses.id, input.selection.vehicleClassId))).limit(1));
    if (!cls) throw badRequest("Choose a vehicle type.", { vehicleClassId: "Choose a vehicle type" });
    const loc = first(await tx.select().from(locations).where(and(eq(locations.orgId, orgId), eq(locations.id, input.selection.locationId), eq(locations.isActive, true))).limit(1));
    if (!loc) throw badRequest("Choose a studio.", { locationId: "Choose a studio" });
    const coverage = cleanCoverage(input.selection.coverage);
    const removal = Array.from(new Set(input.selection.removal.filter(isCoverageKey)));
    if (!coverage.length && !removal.length) throw badRequest("Choose at least one window.");

    const allFilms = await listFilms(tx, orgId, "automotive");
    const vlt = input.selection.vlt;
    const films = allFilms.filter((f) => vlt == null || !f.vltOptions.length || f.vltOptions.includes(vlt));
    if (!films.length) throw badRequest("No film is offered in that shade. Choose another shade.");
    const recommended = films.find((f) => f.id === input.filmId) ?? films.find((f) => f.tier === "better") ?? films[0];

    const { customer } = await findOrCreateCustomer(
      tx,
      orgId,
      {
        firstName: input.contact.firstName,
        lastName: input.contact.lastName,
        email: input.contact.email,
        phone: input.contact.phone,
        type: "individual",
        locationId: loc.id,
        leadSource: "instant_quote",
        marketingEmailOptIn: input.contact.marketingEmailOptIn,
        marketingSmsOptIn: input.contact.marketingSmsOptIn,
      },
      { source: "instant_quote", ip: meta.ip },
    );
    const [vehicle] = await tx
      .insert(vehicles)
      .values({ orgId, customerId: customer.id, year: input.vehicle.year, make: input.vehicle.make, model: input.vehicle.model, vin: input.vehicle.vin?.toUpperCase() ?? null, vehicleClassId: cls.id })
      .returning();
    const label = vehicleLabel(vehicle);
    const { lead } = await captureLead(tx, orgId, {
      customerId: customer.id,
      title: `${label} — window tint`,
      serviceCategory: "automotive",
      source: "instant_quote",
      locationId: loc.id,
      utm: input.utm,
      referralCode: input.referralCode,
    });
    const res = await createAutomotiveEstimate(tx, { orgId }, {
      customerId: customer.id,
      vehicleId: vehicle.id,
      leadId: lead.id,
      locationId: loc.id,
      vehicleClassId: cls.id,
      filmIds: films.map((f) => f.id),
      recommendedFilmId: recommended.id,
      quote: { coverage, removal, vlt, addonIds: input.selection.addonIds },
      discountCode: input.selection.discountCode || null,
      source: "instant_quote",
    });
    const est = res.estimate;
    await tx
      .update(leads)
      .set({ estimateId: est.id, valueCents: est.totalCents, stageKey: res.requiresReview ? "estimate_needed" : "estimate_sent", stageChangedAt: new Date(), updatedAt: new Date() })
      .where(eq(leads.id, lead.id));

    if (res.requiresReview) {
      const roles = (await getSetting(tx, orgId, "notifications")).newLeadRoles;
      await notify(tx, { orgId, title: `Instant quote needs review — ${label}`, body: est.reviewReason ?? undefined, link: `/admin/estimates/${est.id}`, roleKeys: roles, level: "warning", locationId: loc.id });
      return { requiresReview: true as const, token: null, estimateId: est.id, customerId: customer.id, reviewReason: est.reviewReason };
    }
    await tx.update(estimates).set({ status: "sent", sentAt: new Date(), updatedAt: new Date() }).where(eq(estimates.id, est.id));
    await emitEvent(tx, { orgId, type: "quote.completed", entityType: "estimate", entityId: est.id, payload: { estimateId: est.id, customerId: customer.id, leadId: lead.id, vehicleId: vehicle.id, totalCents: est.totalCents } });
    const token = await issueToken(tx, { orgId, scope: "estimate", entityId: est.id, customerId: customer.id });
    return { requiresReview: false as const, token, estimateId: est.id, customerId: customer.id, reviewReason: null };
  });
}

export type PropertyRequestInput = {
  kind: "residential" | "commercial";
  contact: { firstName: string; lastName: string; email: string; phone: string; companyName: string | null; marketingEmailOptIn: boolean; marketingSmsOptIn: boolean };
  locationId: string | null;
  address: { line1: string; city: string | null; state: string | null; postalCode: string | null };
  propertyType: string;
  windowCount: string;
  areas: string | null;
  goals: string[];
  notes: string | null;
  preferredDates: string | null;
  utm: Record<string, string>;
  referralCode: string | null;
};

/** Residential / commercial request: customer + property + site-inspection lead + inbox message. */
export async function createPropertyRequest(db: Db, orgId: string, input: PropertyRequestInput, meta: { ip: string | null }) {
  return db.transaction(async (tx) => {
    let locationId: string | null = null;
    if (input.locationId) {
      const loc = first(await tx.select({ id: locations.id }).from(locations).where(and(eq(locations.orgId, orgId), eq(locations.id, input.locationId))).limit(1));
      locationId = loc?.id ?? null;
    }
    const { customer } = await findOrCreateCustomer(
      tx,
      orgId,
      {
        firstName: input.contact.firstName,
        lastName: input.contact.lastName,
        companyName: input.contact.companyName,
        email: input.contact.email,
        phone: input.contact.phone,
        type: input.kind,
        locationId,
        leadSource: "website",
        marketingEmailOptIn: input.contact.marketingEmailOptIn,
        marketingSmsOptIn: input.contact.marketingSmsOptIn,
      },
      { source: "quote_request", ip: meta.ip },
    );
    const kindLabel = input.kind === "commercial" ? "Commercial" : "Residential";
    const summary = [
      `${kindLabel} window film request`,
      `Property type: ${input.propertyType}`,
      `Approx. windows: ${input.windowCount}`,
      input.areas ? `Rooms / areas: ${input.areas}` : null,
      input.goals.length ? `Goals: ${input.goals.join(", ")}` : null,
      input.preferredDates ? `Preferred consultation dates: ${input.preferredDates}` : null,
      input.notes ? `Notes: ${input.notes}` : null,
      `Address: ${[input.address.line1, input.address.city, input.address.state, input.address.postalCode].filter(Boolean).join(", ")}`,
    ]
      .filter(Boolean)
      .join("\n");
    const name = input.contact.companyName || `${input.contact.lastName} ${input.kind === "commercial" ? "property" : "residence"}`;
    const [property] = await tx
      .insert(properties)
      .values({ orgId, customerId: customer.id, name: name.slice(0, 120), kind: input.kind, addressLine1: input.address.line1, city: input.address.city, state: input.address.state, postalCode: input.address.postalCode, notes: summary })
      .returning();
    const { lead } = await captureLead(tx, orgId, {
      customerId: customer.id,
      title: `${name} — ${input.goals.slice(0, 2).join(" + ") || "window film"}`.slice(0, 200),
      serviceCategory: input.kind,
      source: "website",
      stageKey: "site_inspection",
      locationId,
      utm: input.utm,
      notes: summary,
      referralCode: input.referralCode,
    });
    await recordInbound(tx, { orgId, customerId: customer.id, channel: "web", from: input.contact.email, subject: `${kindLabel} window film request`, body: summary, leadId: lead.id });
    return { leadId: lead.id, customerId: customer.id, propertyId: property.id };
  });
}

/* ─────────────────────────────── Booking ─────────────────────────────── */

export async function bookableLocations(db: DbOrTx, orgId: string) {
  const rows = await db.select().from(locations).where(and(eq(locations.orgId, orgId), eq(locations.isActive, true))).orderBy(asc(locations.name));
  return rows.filter((l) => l.bookingRules.onlineBooking);
}

export type SlotQuery = { locationId: string; durationMin: number; needsBay: boolean; excludeAppointmentId?: string | null };

/** Open dates (with slot counts) for the booking date strip. */
export async function bookingDates(db: DbOrTx, orgId: string, q: SlotQuery, days = 14) {
  const loc = first(await db.select().from(locations).where(and(eq(locations.orgId, orgId), eq(locations.id, q.locationId))).limit(1));
  if (!loc) throw badRequest("Unknown studio.");
  const today = zonedDateKey(new Date(), loc.timezone);
  const max = Math.min(days, loc.bookingRules.maxDaysAhead);
  const out: { dateKey: string; count: number }[] = [];
  for (let i = 0; i < max; i++) {
    const dateKey = addDaysToKey(today, i);
    const { slots } = await getAvailability(db, orgId, { locationId: loc.id, dateKey, durationMin: q.durationMin, needsBay: q.needsBay, excludeAppointmentId: q.excludeAppointmentId });
    out.push({ dateKey, count: slots.length });
  }
  return { timezone: loc.timezone, dates: out };
}

export async function bookingSlots(db: DbOrTx, orgId: string, q: SlotQuery & { dateKey: string }) {
  const { location, slots } = await getAvailability(db, orgId, { locationId: q.locationId, dateKey: q.dateKey, durationMin: q.durationMin, needsBay: q.needsBay, excludeAppointmentId: q.excludeAppointmentId });
  const seen = new Set<number>();
  const unique = slots.filter((s) => (seen.has(s.start.getTime()) ? false : (seen.add(s.start.getTime()), true)));
  return { timezone: location.timezone, slots: unique.map((s) => ({ start: s.start.toISOString(), label: formatInTz(s.start, location.timezone, "time") })) };
}

/** Everything needed to book the install for an accepted estimate (guest token). */
export async function estimateBookingContext(db: DbOrTx, raw: string | null | undefined) {
  const tok = await resolveToken(db, raw, "estimate");
  if (!tok?.entityId) return { kind: "invalid" as const };
  const est = first(await db.select().from(estimates).where(and(eq(estimates.id, tok.entityId), eq(estimates.orgId, tok.orgId))).limit(1));
  if (!est) return { kind: "invalid" as const };
  if (!["accepted", "converted"].includes(est.status)) return { kind: "not_accepted" as const, estimate: est };
  const job = first(await db.select().from(jobs).where(and(eq(jobs.estimateId, est.id), eq(jobs.orgId, est.orgId))).limit(1));
  const location = first(est.locationId ? await db.select().from(locations).where(eq(locations.id, est.locationId)).limit(1) : []);
  if (!job || !location) return { kind: "invalid" as const };
  const customer = first(await db.select().from(customers).where(eq(customers.id, est.customerId)).limit(1));
  const vehicle = first(est.vehicleId ? await db.select().from(vehicles).where(eq(vehicles.id, est.vehicleId)).limit(1) : []);
  const option = first(est.selectedOptionId ? await db.select().from(estimateOptions).where(eq(estimateOptions.id, est.selectedOptionId)).limit(1) : []);
  const film = first(option?.filmProductId ? await db.select().from(filmProducts).where(eq(filmProducts.id, option.filmProductId)).limit(1) : []);
  const deposit = first(await db.select().from(invoices).where(and(eq(invoices.estimateId, est.id), eq(invoices.kind, "deposit"), ne(invoices.status, "void"))).limit(1));
  const pricing = await getSetting(db, est.orgId, "pricing");
  const policies = await getSetting(db, est.orgId, "policies");
  const now = new Date();
  const appts = await db.select().from(appointments).where(and(eq(appointments.jobId, job.id), inArray(appointments.status, ACTIVE_APPOINTMENT)));
  const lapsed = (a: (typeof appts)[number]) => ["hold", "pending_deposit"].includes(a.status) && a.holdExpiresAt !== null && a.holdExpiresAt < now;
  const existing = appts.find((a) => !lapsed(a)) ?? null;
  return {
    kind: "ok" as const,
    orgId: est.orgId,
    token: raw!,
    estimate: est,
    job,
    location,
    customer: customer!,
    vehicle: vehicle ?? null,
    optionName: option?.name ?? est.title,
    filmName: film?.name ?? null,
    vlt: job.vlt,
    deposit: deposit ?? null,
    depositDueCents: deposit && pricing.requireDepositToBook ? balanceOf(deposit) : 0,
    durationMin: Math.max(60, est.durationMin),
    holdMinutes: Math.max(location.bookingRules.holdMinutes, 30),
    existing,
    lapsedIds: appts.filter(lapsed).map((a) => a.id),
    jobStarted: !["pending", "awaiting_deposit", "scheduled"].includes(job.status),
    policies,
  };
}
