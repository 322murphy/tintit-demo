import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import {
  customers,
  estimateApprovals,
  estimateItems,
  estimateOptions,
  estimateVersions,
  estimates,
  filmProducts,
  invoiceItems,
  invoices,
  jobItems,
  jobs,
  leads,
  locations,
  properties,
  propertyWindows,
  vehicles,
  discounts,
} from "@/lib/db/schema";
import { priceAutomotive, computeDeposit, type AutoInput, type QuoteLine } from "@/lib/pricing/automotive";
import { priceArchitectural, type ArchWindow } from "@/lib/pricing/architectural";
import { loadAutoCatalog, filmsByIds } from "./catalog";
import { audit, logActivity, nextNumber } from "./core";
import { emitEvent } from "./automation";
import { getSettings, getSetting } from "@/lib/settings";
import { issueToken } from "@/lib/auth/tokens";
import { sendToCustomer, renderTemplate, getTemplate } from "./messaging";
import { buildVars } from "./automation";
import { applyBps, allocateProportionally } from "@/lib/money";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { coverageLabel } from "@/lib/catalog/coverage";
import { vehicleLabel } from "@/lib/utils";
import { sql } from "drizzle-orm";

type Actor = { orgId: string; userId?: string | null };

type OptionDraft = {
  name: string;
  description?: string | null;
  filmProductId?: string | null;
  isRecommended: boolean;
  lines: { kind: string; description: string; quantity: number; unitPriceCents: number; totalCents: number; taxable: boolean; coverageKey?: string | null; meta?: Record<string, unknown> }[];
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  depositCents: number;
  durationMin: number;
  meta?: Record<string, unknown>;
};

async function writeVersion(db: DbOrTx, estimateId: string, version: number, options: OptionDraft[], snapshot: Record<string, unknown>, userId?: string | null, reason?: string) {
  await db.insert(estimateVersions).values({
    estimateId,
    version,
    snapshot: { ...snapshot, options: options.map((o) => ({ ...o })) },
    totalCents: options.find((o) => o.isRecommended)?.totalCents ?? options[0]?.totalCents ?? 0,
    createdBy: userId ?? null,
    reason: reason ?? null,
  });
  for (const [i, o] of options.entries()) {
    const [opt] = await db
      .insert(estimateOptions)
      .values({
        estimateId,
        version,
        name: o.name,
        description: o.description ?? null,
        filmProductId: o.filmProductId ?? null,
        isRecommended: o.isRecommended,
        position: i,
        subtotalCents: o.subtotalCents,
        discountCents: o.discountCents,
        taxCents: o.taxCents,
        totalCents: o.totalCents,
        depositCents: o.depositCents,
        durationMin: o.durationMin,
        meta: o.meta ?? {},
      })
      .returning();
    if (o.lines.length) {
      await db.insert(estimateItems).values(
        o.lines.map((l, j) => ({
          estimateId,
          optionId: opt.id,
          version,
          kind: l.kind,
          description: l.description,
          quantity: l.quantity,
          unitPriceCents: l.unitPriceCents,
          totalCents: l.totalCents,
          taxable: l.taxable,
          coverageKey: l.coverageKey ?? null,
          meta: l.meta ?? {},
          position: j,
        })),
      );
    }
  }
}

function headline(options: OptionDraft[]) {
  const rec = options.find((o) => o.isRecommended) ?? options[0];
  return {
    subtotalCents: rec?.subtotalCents ?? 0,
    discountCents: rec?.discountCents ?? 0,
    taxCents: rec?.taxCents ?? 0,
    totalCents: rec?.totalCents ?? 0,
    depositCents: rec?.depositCents ?? 0,
    durationMin: rec?.durationMin ?? 0,
  };
}

export type AutoEstimateInput = {
  customerId: string;
  vehicleId: string;
  leadId?: string | null;
  locationId: string;
  vehicleClassId: string;
  filmIds: string[];
  recommendedFilmId?: string | null;
  quote: AutoInput;
  discountCode?: string | null;
  fleetAccountId?: string | null;
  source: string;
  notesCustomer?: string | null;
  notesInternal?: string | null;
};

/** Prices each film as an option (good / better / best) and persists an estimate. */
export async function createAutomotiveEstimate(db: DbOrTx, actor: Actor, input: AutoEstimateInput) {
  if (!input.filmIds.length) throw badRequest("Choose at least one film.");
  const [vehicle] = await db.select().from(vehicles).where(and(eq(vehicles.id, input.vehicleId), eq(vehicles.orgId, actor.orgId))).limit(1);
  if (!vehicle) throw notFound("Vehicle");
  const settings = await getSettings(db, actor.orgId);

  const options: OptionDraft[] = [];
  const reviewReasons = new Set<string>();
  const warnings = new Set<string>();
  for (const filmId of input.filmIds) {
    const cat = await loadAutoCatalog(db, actor.orgId, { vehicleClassId: input.vehicleClassId, filmId, locationId: input.locationId, fleetAccountId: input.fleetAccountId, discountCode: input.discountCode });
    const res = priceAutomotive(input.quote, cat);
    res.warnings.forEach((w) => warnings.add(w));
    if (!res.ok) {
      res.manualReview.reasons.forEach((r) => reviewReasons.add(r));
      continue;
    }
    options.push({
      name: cat.film.name,
      filmProductId: filmId,
      isRecommended: false,
      lines: res.lines.map((l: QuoteLine) => ({ ...l, coverageKey: l.coverageKey ?? null })),
      subtotalCents: res.subtotalCents,
      discountCents: res.discountCents,
      taxCents: res.taxCents,
      totalCents: res.totalCents,
      depositCents: res.depositCents,
      durationMin: res.durationMin,
      meta: { appliedPackage: res.appliedPackage, vlt: input.quote.vlt ?? null, coverage: input.quote.coverage, removal: input.quote.removal },
    });
  }
  const recIdx = Math.max(0, options.findIndex((o) => o.filmProductId === input.recommendedFilmId));
  if (options[recIdx]) options[recIdx].isRecommended = true;

  const requiresReview = options.length === 0 || reviewReasons.size > 0;
  const number = await nextNumber(db, actor.orgId, "estimate");
  const title = `${vehicleLabel(vehicle)} — ${input.quote.coverage.map(coverageLabel).join(", ") || "Tint service"}`;
  const [est] = await db
    .insert(estimates)
    .values({
      orgId: actor.orgId,
      locationId: input.locationId,
      number,
      kind: "automotive",
      status: "draft",
      customerId: input.customerId,
      leadId: input.leadId ?? null,
      vehicleId: vehicle.id,
      fleetAccountId: input.fleetAccountId ?? null,
      title: title.slice(0, 200),
      validUntil: new Date(Date.now() + settings.pricing.quoteValidityDays * 86400_000),
      ...headline(options),
      input: { ...input, warnings: Array.from(warnings) } as unknown as Record<string, unknown>,
      requiresReview,
      reviewReason: requiresReview ? Array.from(reviewReasons).join(" ") || "No priced options." : null,
      notesCustomer: input.notesCustomer ?? null,
      notesInternal: input.notesInternal ?? null,
      terms: settings.policies.estimateTerms || null,
      source: input.source,
      createdBy: actor.userId ?? null,
    })
    .returning();
  await writeVersion(db, est.id, 1, options, { kind: "automotive", input, vehicle, warnings: Array.from(warnings) }, actor.userId, "Initial");
  if (input.discountCode && options.length) {
    await db.update(discounts).set({ redemptions: sql`${discounts.redemptions} + 1` }).where(and(eq(discounts.orgId, actor.orgId), eq(discounts.code, input.discountCode.toUpperCase())));
  }
  await logActivity(db, { orgId: actor.orgId, type: "estimate.created", summary: `Estimate ${number} created (${input.source})`, customerId: input.customerId, leadId: input.leadId, estimateId: est.id, userId: actor.userId });
  return { estimate: est, options, requiresReview, reviewReasons: Array.from(reviewReasons), warnings: Array.from(warnings) };
}

/** Architectural (residential/commercial) proposal from recorded property windows. */
export async function createArchitecturalEstimate(
  db: DbOrTx,
  actor: Actor,
  input: { customerId: string; propertyId: string; locationId: string; leadId?: string | null; filmIds: string[]; recommendedFilmId?: string | null; travelMiles: number; windowIds?: string[]; notesCustomer?: string | null },
) {
  const [property] = await db.select().from(properties).where(and(eq(properties.id, input.propertyId), eq(properties.orgId, actor.orgId))).limit(1);
  if (!property) throw notFound("Property");
  const wins = await db
    .select()
    .from(propertyWindows)
    .where(and(eq(propertyWindows.propertyId, property.id), input.windowIds?.length ? inArray(propertyWindows.id, input.windowIds) : undefined))
    .orderBy(asc(propertyWindows.building), asc(propertyWindows.floor), asc(propertyWindows.room));
  if (!wins.length) throw badRequest("Record window measurements for this property first.");
  const films = await filmsByIds(db, actor.orgId, input.filmIds);
  if (!films.length) throw badRequest("Choose at least one film.");
  const [loc] = await db.select().from(locations).where(eq(locations.id, input.locationId)).limit(1);
  const settings = await getSettings(db, actor.orgId);
  const a = settings.architectural;
  const result = priceArchitectural(
    wins.map<ArchWindow>((w) => ({ id: w.id, building: w.building, floor: w.floor, room: w.room, label: w.label, widthIn: w.widthIn, heightIn: w.heightIn, quantity: w.quantity, glassType: w.glassType, accessRequirement: w.accessRequirement, existingFilm: w.existingFilm })),
    films.map((f) => ({ id: f.id, name: f.name, technology: f.technology, costPerLinearFtCents: f.costPerLinearFtCents, rollWidthsIn: f.rollWidthsIn })),
    {
      ...a,
      travelMiles: input.travelMiles,
      taxRateBps: loc?.taxRateBps ?? 0,
      deposit: { type: settings.pricing.depositType, value: settings.pricing.depositValue, minimumCents: settings.pricing.depositMinimumCents },
    },
  );

  const options: OptionDraft[] = result.options.map((o) => ({
    name: o.filmName,
    filmProductId: o.filmId,
    isRecommended: o.filmId === (input.recommendedFilmId ?? films[0].id),
    lines: o.rooms.map((r) => ({ kind: "room", description: `${r.room} — ${r.sqft.toFixed(1)} sq ft`, quantity: r.sqft, unitPriceCents: Math.round(r.priceCents / Math.max(r.sqft, 0.01)), totalCents: r.priceCents, taxable: true })),
    subtotalCents: o.subtotalCents,
    discountCents: 0,
    taxCents: o.taxCents,
    totalCents: o.totalCents,
    depositCents: o.depositCents,
    durationMin: o.durationMin,
    meta: { totalSqft: o.totalSqft, materialLinearFt: o.materialLinearFt, costs: o.costs, marginCents: o.marginCents, laborHours: o.laborHours, minimumApplied: o.minimumApplied, windows: o.windows },
  }));
  if (!options.some((o) => o.isRecommended) && options[0]) options[0].isRecommended = true;

  const number = await nextNumber(db, actor.orgId, "estimate");
  const [est] = await db
    .insert(estimates)
    .values({
      orgId: actor.orgId,
      locationId: input.locationId,
      number,
      kind: "architectural",
      status: "draft",
      customerId: input.customerId,
      leadId: input.leadId ?? null,
      propertyId: property.id,
      title: `${property.name} — ${property.kind === "commercial" ? "Commercial" : "Residential"} window film`,
      validUntil: new Date(Date.now() + settings.pricing.quoteValidityDays * 86400_000),
      ...headline(options),
      input: input as unknown as Record<string, unknown>,
      requiresReview: result.review.required,
      reviewReason: result.review.reasons.join(" ") || null,
      notesCustomer: input.notesCustomer ?? null,
      terms: settings.policies.estimateTerms || null,
      source: "staff",
      createdBy: actor.userId ?? null,
    })
    .returning();
  await writeVersion(db, est.id, 1, options, { kind: "architectural", input, review: result.review }, actor.userId, "Initial");
  await logActivity(db, { orgId: actor.orgId, type: "estimate.created", summary: `Proposal ${number} created`, customerId: input.customerId, estimateId: est.id, userId: actor.userId });
  return { estimate: est, review: result.review };
}

export type ManualOptionInput = { name: string; description?: string | null; isRecommended?: boolean; items: { description: string; quantity: number; unitPriceCents: number; taxable: boolean }[]; discountCents?: number };

function buildManualOption(o: ManualOptionInput, taxRateBps: number, depositRule: Parameters<typeof computeDeposit>[1]): OptionDraft {
  const lines = o.items.map((i) => ({ kind: "service", description: i.description, quantity: i.quantity, unitPriceCents: i.unitPriceCents, totalCents: Math.round(i.quantity * i.unitPriceCents), taxable: i.taxable }));
  const subtotal = lines.reduce((s, l) => s + l.totalCents, 0);
  const discount = Math.min(subtotal, Math.max(0, o.discountCents ?? 0));
  if (discount > 0) lines.push({ kind: "discount", description: "Discount", quantity: 1, unitPriceCents: -discount, totalCents: -discount, taxable: true });
  const positive = lines.filter((l) => l.totalCents > 0);
  const shares = allocateProportionally(discount, positive.map((l) => l.totalCents));
  const taxable = positive.reduce((s, l, i) => s + (l.taxable ? l.totalCents - shares[i] : 0), 0);
  const tax = applyBps(Math.max(0, taxable), taxRateBps);
  const total = subtotal - discount + tax;
  return { name: o.name, description: o.description, isRecommended: Boolean(o.isRecommended), lines, subtotalCents: subtotal, discountCents: discount, taxCents: tax, totalCents: total, depositCents: computeDeposit(total, depositRule), durationMin: 0 };
}

export async function createManualEstimate(
  db: DbOrTx,
  actor: Actor,
  input: { customerId: string; locationId: string; title: string; vehicleId?: string | null; propertyId?: string | null; leadId?: string | null; fleetAccountId?: string | null; options: ManualOptionInput[]; notesCustomer?: string | null; notesInternal?: string | null },
) {
  if (!input.options.length || input.options.every((o) => !o.items.length)) throw badRequest("Add at least one line item.");
  const [loc] = await db.select().from(locations).where(and(eq(locations.id, input.locationId), eq(locations.orgId, actor.orgId))).limit(1);
  if (!loc) throw notFound("Location");
  const settings = await getSettings(db, actor.orgId);
  const rule = { type: settings.pricing.depositType, value: settings.pricing.depositValue, minimumCents: settings.pricing.depositMinimumCents };
  const options = input.options.map((o) => buildManualOption(o, loc.taxRateBps, rule));
  if (!options.some((o) => o.isRecommended)) options[0].isRecommended = true;
  const number = await nextNumber(db, actor.orgId, "estimate");
  const [est] = await db
    .insert(estimates)
    .values({
      orgId: actor.orgId,
      locationId: loc.id,
      number,
      kind: "manual",
      customerId: input.customerId,
      vehicleId: input.vehicleId ?? null,
      propertyId: input.propertyId ?? null,
      leadId: input.leadId ?? null,
      fleetAccountId: input.fleetAccountId ?? null,
      title: input.title,
      validUntil: new Date(Date.now() + settings.pricing.quoteValidityDays * 86400_000),
      ...headline(options),
      notesCustomer: input.notesCustomer ?? null,
      notesInternal: input.notesInternal ?? null,
      terms: settings.policies.estimateTerms || null,
      createdBy: actor.userId ?? null,
    })
    .returning();
  await writeVersion(db, est.id, 1, options, { kind: "manual", input }, actor.userId, "Initial");
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "estimate.create_manual", entityType: "estimate", entityId: est.id, summary: `Manual estimate ${number} with custom pricing` });
  return { estimate: est };
}

/** New version with manually adjusted options. Accepted estimates are locked. */
export async function reviseEstimate(db: DbOrTx, actor: Actor & { userId: string }, estimateId: string, options: ManualOptionInput[], reason: string) {
  const est = await getEstimateRow(db, actor.orgId, estimateId);
  if (["accepted", "converted"].includes(est.status)) throw conflict("Accepted estimates are locked. Create a change order instead.");
  const [loc] = await db.select().from(locations).where(eq(locations.id, est.locationId!)).limit(1);
  const settings = await getSettings(db, actor.orgId);
  const rule = { type: settings.pricing.depositType, value: settings.pricing.depositValue, minimumCents: settings.pricing.depositMinimumCents };
  const drafts = options.map((o) => buildManualOption(o, loc?.taxRateBps ?? 0, rule));
  if (!drafts.some((o) => o.isRecommended)) drafts[0].isRecommended = true;
  const version = est.currentVersion + 1;
  await writeVersion(db, est.id, version, drafts, { kind: est.kind, revisedFrom: est.currentVersion }, actor.userId, reason);
  await db
    .update(estimates)
    .set({ currentVersion: version, status: "draft", ...headline(drafts), requiresReview: false, reviewReason: null, updatedAt: new Date() })
    .where(eq(estimates.id, est.id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "estimate.revise", entityType: "estimate", entityId: est.id, summary: `Estimate ${est.number} revised to v${version}`, reason, before: { totalCents: est.totalCents }, after: { totalCents: headline(drafts).totalCents } });
  await logActivity(db, { orgId: actor.orgId, type: "estimate.revised", summary: `Estimate ${est.number} revised (v${version}): ${reason}`, customerId: est.customerId, estimateId: est.id, userId: actor.userId });
  return version;
}

export async function getEstimateRow(db: DbOrTx, orgId: string, id: string) {
  const [est] = await db.select().from(estimates).where(and(eq(estimates.id, id), eq(estimates.orgId, orgId))).limit(1);
  if (!est) throw notFound("Estimate");
  return est;
}

export async function getEstimateFull(db: DbOrTx, orgId: string, id: string, version?: number) {
  const est = await getEstimateRow(db, orgId, id);
  const v = version ?? est.currentVersion;
  const opts = await db.select().from(estimateOptions).where(and(eq(estimateOptions.estimateId, id), eq(estimateOptions.version, v))).orderBy(asc(estimateOptions.position));
  const items = await db.select().from(estimateItems).where(and(eq(estimateItems.estimateId, id), eq(estimateItems.version, v))).orderBy(asc(estimateItems.position));
  const versions = await db.select().from(estimateVersions).where(eq(estimateVersions.estimateId, id)).orderBy(desc(estimateVersions.version));
  const approvals = await db.select().from(estimateApprovals).where(eq(estimateApprovals.estimateId, id)).orderBy(desc(estimateApprovals.acceptedAt));
  const [customer] = await db.select().from(customers).where(eq(customers.id, est.customerId)).limit(1);
  const vehicle = est.vehicleId ? (await db.select().from(vehicles).where(eq(vehicles.id, est.vehicleId)).limit(1))[0] ?? null : null;
  const property = est.propertyId ? (await db.select().from(properties).where(eq(properties.id, est.propertyId)).limit(1))[0] ?? null : null;
  const location = est.locationId ? (await db.select().from(locations).where(eq(locations.id, est.locationId)).limit(1))[0] ?? null : null;
  const filmIds = opts.map((o) => o.filmProductId).filter(Boolean) as string[];
  const films = filmIds.length ? await db.select().from(filmProducts).where(inArray(filmProducts.id, filmIds)) : [];
  return {
    estimate: est,
    version: v,
    options: opts.map((o) => ({ ...o, items: items.filter((i) => i.optionId === o.id), film: films.find((f) => f.id === o.filmProductId) ?? null })),
    versions,
    approvals,
    customer: customer!,
    vehicle,
    property,
    location,
  };
}

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

export async function estimateLink(db: DbOrTx, orgId: string, estimateId: string, customerId: string) {
  return `${appUrl()}/e/${await issueToken(db, { orgId, scope: "estimate", entityId: estimateId, customerId })}`;
}

/** Sends the estimate via email and/or SMS (staff-initiated sends are live). */
export async function sendEstimate(db: DbOrTx, actor: Actor, estimateId: string, channels: ("email" | "sms")[]) {
  const est = await getEstimateRow(db, actor.orgId, estimateId);
  if (est.requiresReview) throw conflict("This estimate needs review. Revise the pricing before sending.");
  if (["accepted", "converted", "declined"].includes(est.status)) throw conflict(`Estimate is ${est.status}.`);
  const pricing = await getSetting(db, actor.orgId, "pricing");
  const validUntil = new Date(Date.now() + pricing.quoteValidityDays * 86400_000);
  await db.update(estimates).set({ status: est.status === "viewed" ? "viewed" : "sent", sentAt: new Date(), validUntil, updatedAt: new Date() }).where(eq(estimates.id, est.id));
  const vars = await buildVars(db, actor.orgId, { customerId: est.customerId, estimateId: est.id, vehicleId: est.vehicleId });
  const results: { channel: string; status: string; error?: string | null }[] = [];
  for (const channel of channels) {
    const t = await getTemplate(db, actor.orgId, "estimate_sent", channel);
    const body = t ? renderTemplate(t.body, vars) : `Your estimate ${est.number} is ready: ${vars.estimateUrl}`;
    const msg = await sendToCustomer(db, { orgId: actor.orgId, customerId: est.customerId, channel, category: "transactional", subject: t?.subject ? renderTemplate(t.subject, vars) : `Estimate ${est.number}`, body, templateKey: "estimate_sent", userId: actor.userId, leadId: est.leadId });
    results.push({ channel, status: msg.status, error: msg.error });
  }
  if (est.leadId) await db.update(leads).set({ stageKey: "estimate_sent", stageChangedAt: new Date(), valueCents: est.totalCents, estimateId: est.id, updatedAt: new Date() }).where(eq(leads.id, est.leadId));
  await logActivity(db, { orgId: actor.orgId, type: "estimate.sent", summary: `Estimate ${est.number} sent (${channels.join(" + ")})`, customerId: est.customerId, estimateId: est.id, leadId: est.leadId, userId: actor.userId });
  await emitEvent(db, { orgId: actor.orgId, type: "estimate.sent", entityType: "estimate", entityId: est.id, payload: { estimateId: est.id, customerId: est.customerId, leadId: est.leadId, vehicleId: est.vehicleId }, actorId: actor.userId });
  return { link: vars.estimateUrl, results };
}

export async function markEstimateViewed(db: DbOrTx, orgId: string, estimateId: string) {
  const est = await getEstimateRow(db, orgId, estimateId);
  if (est.status === "sent" || (est.status === "draft" && est.source !== "staff" && !est.requiresReview)) {
    await db.update(estimates).set({ status: "viewed", viewedAt: new Date() }).where(eq(estimates.id, est.id));
    await emitEvent(db, { orgId, type: "estimate.viewed", entityType: "estimate", entityId: est.id, payload: { estimateId: est.id, customerId: est.customerId } });
  }
}

export function estimateIsExpired(est: { validUntil: Date | null; status: string }) {
  return est.status === "expired" || (est.validUntil !== null && est.validUntil < new Date() && !["accepted", "converted"].includes(est.status));
}

export type AcceptInput = {
  estimateId: string;
  optionId: string;
  signerName: string;
  signerEmail?: string | null;
  signatureKind: "typed" | "drawn";
  signatureData: string;
  ip?: string | null;
  userAgent?: string | null;
  acceptedByStaffId?: string | null;
};

/**
 * Customer approval: records signature, locks the version, creates the job,
 * raises a deposit invoice when required and advances the pipeline.
 * Must run inside a transaction.
 */
export async function acceptEstimate(db: DbOrTx, orgId: string, input: AcceptInput) {
  const est = await getEstimateRow(db, orgId, input.estimateId);
  if (est.status === "accepted" || est.status === "converted") {
    const [job] = await db.select().from(jobs).where(eq(jobs.estimateId, est.id)).limit(1);
    const [dep] = await db.select().from(invoices).where(and(eq(invoices.estimateId, est.id), eq(invoices.kind, "deposit"))).limit(1);
    return { estimate: est, jobId: job?.id ?? null, depositInvoiceId: dep?.id ?? null, alreadyAccepted: true };
  }
  if (est.status === "declined") throw conflict("This estimate was declined. Ask the shop for a new one.");
  if (estimateIsExpired(est)) throw conflict("This estimate has expired. Ask the shop for an updated estimate.");
  if (est.requiresReview) throw conflict("This estimate is awaiting review by the shop.");
  const [option] = await db.select().from(estimateOptions).where(and(eq(estimateOptions.id, input.optionId), eq(estimateOptions.estimateId, est.id), eq(estimateOptions.version, est.currentVersion))).limit(1);
  if (!option) throw badRequest("Choose one of the current options.");
  const items = await db.select().from(estimateItems).where(eq(estimateItems.optionId, option.id)).orderBy(asc(estimateItems.position));
  const settings = await getSettings(db, orgId);

  await db.insert(estimateApprovals).values({
    estimateId: est.id,
    version: est.currentVersion,
    optionId: option.id,
    signerName: input.signerName,
    signerEmail: input.signerEmail ?? null,
    signatureKind: input.signatureKind,
    signatureData: input.signatureData.slice(0, 200_000),
    termsSnapshot: est.terms ?? settings.policies.estimateTerms ?? null,
    ip: input.ip ?? null,
    userAgent: input.userAgent?.slice(0, 400) ?? null,
  });
  await db.update(estimateVersions).set({ lockedAt: new Date() }).where(and(eq(estimateVersions.estimateId, est.id), eq(estimateVersions.version, est.currentVersion)));
  await db
    .update(estimates)
    .set({
      status: "accepted",
      acceptedAt: new Date(),
      selectedOptionId: option.id,
      subtotalCents: option.subtotalCents,
      discountCents: option.discountCents,
      taxCents: option.taxCents,
      totalCents: option.totalCents,
      depositCents: option.depositCents,
      durationMin: option.durationMin,
      updatedAt: new Date(),
    })
    .where(eq(estimates.id, est.id));

  const meta = option.meta as { coverage?: string[]; vlt?: number | null; windows?: unknown };
  const jobNumber = await nextNumber(db, orgId, "job");
  const filmItems = items.filter((i) => i.kind !== "discount" && i.kind !== "adjustment");
  const [job] = await db
    .insert(jobs)
    .values({
      orgId,
      locationId: est.locationId!,
      number: jobNumber,
      kind: est.kind === "architectural" ? "architectural" : "automotive",
      status: option.depositCents > 0 ? "awaiting_deposit" : "pending",
      customerId: est.customerId,
      vehicleId: est.vehicleId,
      propertyId: est.propertyId,
      estimateId: est.id,
      estimateVersion: est.currentVersion,
      fleetAccountId: est.fleetAccountId,
      title: est.title,
      coverage: meta.coverage ?? [],
      filmProductId: option.filmProductId,
      vlt: meta.vlt ?? null,
      estimatedLaborMin: option.durationMin,
      priceTotalCents: option.totalCents,
      customerNotes: est.notesCustomer,
    })
    .returning();
  if (filmItems.length) {
    await db.insert(jobItems).values(
      filmItems.map((i, idx) => ({ jobId: job.id, description: i.description, coverageKey: i.coverageKey, filmProductId: option.filmProductId, quantity: i.quantity, unitPriceCents: i.unitPriceCents, totalCents: i.totalCents, position: idx })),
    );
  }

  let depositInvoiceId: string | null = null;
  if (option.depositCents > 0) {
    const number = await nextNumber(db, orgId, "invoice");
    const [inv] = await db
      .insert(invoices)
      .values({
        orgId,
        locationId: est.locationId,
        number,
        kind: "deposit",
        status: "unpaid",
        customerId: est.customerId,
        fleetAccountId: est.fleetAccountId,
        jobId: job.id,
        estimateId: est.id,
        issuedAt: new Date(),
        dueAt: new Date(),
        subtotalCents: option.depositCents,
        totalCents: option.depositCents,
        notes: `Deposit toward estimate ${est.number}. Applied to your final invoice.`,
      })
      .returning();
    await db.insert(invoiceItems).values({ invoiceId: inv.id, description: `Deposit — estimate ${est.number} (${option.name})`, quantity: 1, unitPriceCents: option.depositCents, totalCents: option.depositCents, taxable: false });
    depositInvoiceId = inv.id;
  }

  if (est.leadId) {
    await db
      .update(leads)
      .set({ stageKey: option.depositCents > 0 ? "deposit_requested" : "estimate_accepted", valueCents: option.totalCents, stageChangedAt: new Date(), updatedAt: new Date() })
      .where(eq(leads.id, est.leadId));
  }
  await logActivity(db, {
    orgId,
    type: "estimate.accepted",
    summary: `Estimate ${est.number} accepted — ${option.name} by ${input.signerName}`,
    customerId: est.customerId,
    estimateId: est.id,
    leadId: est.leadId,
    jobId: job.id,
    userId: input.acceptedByStaffId ?? null,
  });
  await emitEvent(db, {
    orgId,
    type: "estimate.accepted",
    entityType: "estimate",
    entityId: est.id,
    payload: { estimateId: est.id, customerId: est.customerId, leadId: est.leadId, jobId: job.id, invoiceId: depositInvoiceId, totalCents: option.totalCents },
  });
  return { estimate: est, jobId: job.id, depositInvoiceId, alreadyAccepted: false };
}

export async function declineEstimate(db: DbOrTx, orgId: string, estimateId: string, reason: string | null, userId?: string | null) {
  const est = await getEstimateRow(db, orgId, estimateId);
  if (["accepted", "converted"].includes(est.status)) throw conflict("Accepted estimates cannot be declined.");
  await db.update(estimates).set({ status: "declined", declinedAt: new Date(), updatedAt: new Date() }).where(eq(estimates.id, est.id));
  if (est.leadId) await db.update(leads).set({ stageKey: "follow_up", stageChangedAt: new Date() }).where(eq(leads.id, est.leadId));
  await logActivity(db, { orgId, type: "estimate.declined", summary: `Estimate ${est.number} declined${reason ? `: ${reason}` : ""}`, customerId: est.customerId, estimateId: est.id, userId });
  await emitEvent(db, { orgId, type: "estimate.declined", entityType: "estimate", entityId: est.id, payload: { estimateId: est.id, customerId: est.customerId, leadId: est.leadId, reason } });
}
