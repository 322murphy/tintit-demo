import { and, asc, desc, eq, gt, isNull, lte, or, sql } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import {
  announcements,
  blogPosts,
  cmsPages,
  customers,
  faqs,
  featureFlags,
  galleryItems,
  redirects,
  serviceAreas,
  serviceCategories,
  services,
  testimonials,
  tintLawGuidance,
  type WeeklyHours,
} from "@/lib/db/schema";
import { isCoverageKey } from "@/lib/catalog/coverage";
import { priceAutomotive } from "@/lib/pricing/automotive";
import { zonedParts } from "@/lib/dates";
import { getLocations } from "./core";
import { listFilms, listPackages, listVehicleClasses, loadAutoCatalog } from "./catalog";
import { captureLead, findOrCreateCustomer } from "./customers";
import { recordInbound } from "./messaging";

/**
 * Read models for the public website. Every query is scoped to the public org
 * and only returns published / enabled / approved rows.
 */

export type CmsPage = typeof cmsPages.$inferSelect;
export type SiteLocation = Awaited<ReturnType<typeof getLocations>>[number];

/* ─────────────────────────────── CMS & navigation ─────────────────────────────── */

export async function getCmsPage(db: DbOrTx, orgId: string, slug: string) {
  const [page] = await db.select().from(cmsPages).where(and(eq(cmsPages.orgId, orgId), eq(cmsPages.slug, slug))).limit(1);
  return page ?? null;
}

export async function publishedPageSlugs(db: DbOrTx, orgId: string) {
  const rows = await db
    .select({ slug: cmsPages.slug, kind: cmsPages.kind, updatedAt: cmsPages.updatedAt })
    .from(cmsPages)
    .where(and(eq(cmsPages.orgId, orgId), eq(cmsPages.status, "published")));
  return rows;
}

export async function listNavPages(db: DbOrTx, orgId: string) {
  return db
    .select({ slug: cmsPages.slug, title: cmsPages.title, navLabel: cmsPages.navLabel })
    .from(cmsPages)
    .where(and(eq(cmsPages.orgId, orgId), eq(cmsPages.status, "published"), eq(cmsPages.showInNav, true)))
    .orderBy(asc(cmsPages.navPosition));
}

export async function getActiveAnnouncement(db: DbOrTx, orgId: string, now = new Date()) {
  const [row] = await db
    .select()
    .from(announcements)
    .where(
      and(
        eq(announcements.orgId, orgId),
        eq(announcements.isActive, true),
        or(isNull(announcements.startsAt), lte(announcements.startsAt, now)),
        or(isNull(announcements.endsAt), gt(announcements.endsAt, now)),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function getFeatureFlags(db: DbOrTx, orgId: string) {
  const rows = await db.select().from(featureFlags).where(eq(featureFlags.orgId, orgId));
  return Object.fromEntries(rows.map((r) => [r.key, r.enabled])) as Record<string, boolean>;
}

/** Looks up an active redirect for a path and counts the hit. */
export async function resolveRedirect(db: DbOrTx, orgId: string, path: string) {
  const [row] = await db
    .select()
    .from(redirects)
    .where(and(eq(redirects.orgId, orgId), eq(redirects.fromPath, path), eq(redirects.isActive, true)))
    .limit(1);
  if (!row) return null;
  await db.update(redirects).set({ hits: sql`${redirects.hits} + 1` }).where(eq(redirects.id, row.id));
  return row;
}

/* ─────────────────────────────── Catalog read models ─────────────────────────────── */

export async function serviceBySlug(db: DbOrTx, orgId: string, slug: string) {
  const [row] = await db.select().from(services).where(and(eq(services.orgId, orgId), eq(services.slug, slug))).limit(1);
  return row ?? null;
}

export type WebsiteServiceGroup = {
  key: string;
  name: string;
  services: { id: string; name: string; slug: string; shortDescription: string | null; href: string | null }[];
};

/** Enabled, website-visible services grouped by category; links only to published pages. */
export async function listWebsiteServices(db: DbOrTx, orgId: string): Promise<WebsiteServiceGroup[]> {
  const rows = await db
    .select({ service: services, category: serviceCategories })
    .from(services)
    .innerJoin(serviceCategories, eq(serviceCategories.id, services.categoryId))
    .where(and(eq(services.orgId, orgId), eq(services.isEnabled, true), eq(services.showOnWebsite, true), eq(serviceCategories.isEnabled, true)))
    .orderBy(asc(serviceCategories.position), asc(services.position));
  const published = new Set((await publishedPageSlugs(db, orgId)).map((p) => p.slug));
  const groups: WebsiteServiceGroup[] = [];
  for (const { service, category } of rows) {
    let g = groups.find((x) => x.key === category.key);
    if (!g) groups.push((g = { key: category.key, name: category.name, services: [] }));
    g.services.push({ id: service.id, name: service.name, slug: service.slug, shortDescription: service.shortDescription, href: published.has(service.slug) ? `/${service.slug}` : null });
  }
  return groups;
}

const TIER_RANK: Record<string, number> = { good: 0, better: 1, best: 2 };

export type PublicFilm = Awaited<ReturnType<typeof listFilms>>[number];

/** Active films for an application, ordered good → better → best. */
export async function listPublicFilms(db: DbOrTx, orgId: string, application: "automotive" | "architectural") {
  const rows = await listFilms(db, orgId, application);
  return rows.sort((a, b) => (TIER_RANK[a.tier ?? ""] ?? 9) - (TIER_RANK[b.tier ?? ""] ?? 9) || a.position - b.position);
}

export type PriceCell = { kind: "price"; cents: number } | { kind: "review" } | { kind: "unavailable" };

export type PriceMatrix = {
  location: { id: string; name: string } | null;
  films: { id: string; name: string; tier: string | null; technology: string }[];
  packages: { id: string; name: string; slug: string; description: string | null; coverageKeys: string[] }[];
  classes: { id: string; key: string; name: string; requiresManualReview: boolean; cells: Record<string, Record<string, PriceCell>> }[];
};

/**
 * Live "from" prices (before tax) for featured packages × film tiers, computed
 * by the same engine the instant quote uses, at the first active location.
 */
export async function featuredPriceMatrix(db: DbOrTx, orgId: string, opts: { classKeys?: string[] } = {}): Promise<PriceMatrix> {
  const [loc] = await getLocations(db, orgId, { activeOnly: true });
  const films = (await listPublicFilms(db, orgId, "automotive")).filter((f) => f.tier);
  const pkgs = (await listPackages(db, orgId)).filter((p) => p.isFeatured);
  const allClasses = await listVehicleClasses(db, orgId);
  const classes = opts.classKeys ? allClasses.filter((c) => opts.classKeys!.includes(c.key)) : allClasses;
  const out: PriceMatrix = {
    location: loc ? { id: loc.id, name: loc.name } : null,
    films: films.map((f) => ({ id: f.id, name: f.name, tier: f.tier, technology: f.technology })),
    packages: pkgs.map((p) => ({ id: p.id, name: p.name, slug: p.slug, description: p.description, coverageKeys: p.coverageKeys })),
    classes: [],
  };
  if (!loc || !films.length || !pkgs.length) return out;

  for (const cls of classes) {
    const cells: Record<string, Record<string, PriceCell>> = {};
    const base = await loadAutoCatalog(db, orgId, { vehicleClassId: cls.id, filmId: films[0].id, locationId: loc.id });
    for (const pkg of pkgs) {
      cells[pkg.id] = {};
      for (const film of films) {
        const cat = { ...base, film: { id: film.id, name: film.name, technology: film.technology, priceAdjustBps: film.priceAdjustBps, vltOptions: film.vltOptions } };
        const r = priceAutomotive({ coverage: pkg.coverageKeys.filter(isCoverageKey), removal: [] }, cat);
        cells[pkg.id][film.id] = r.manualReview.required ? { kind: "review" } : r.ok ? { kind: "price", cents: r.totalCents - r.taxCents } : { kind: "unavailable" };
      }
    }
    out.classes.push({ id: cls.id, key: cls.key, name: cls.name, requiresManualReview: cls.requiresManualReview, cells });
  }
  return out;
}

/* ─────────────────────────────── Content ─────────────────────────────── */

export async function listGallery(db: DbOrTx, orgId: string, category?: string | null) {
  return db
    .select()
    .from(galleryItems)
    .where(and(eq(galleryItems.orgId, orgId), eq(galleryItems.isPublished, true), category ? eq(galleryItems.category, category as never) : undefined))
    .orderBy(asc(galleryItems.position));
}

export async function listApprovedTestimonials(db: DbOrTx, orgId: string, limit = 24) {
  return db
    .select()
    .from(testimonials)
    .where(and(eq(testimonials.orgId, orgId), eq(testimonials.status, "approved")))
    .orderBy(asc(testimonials.isSample), desc(testimonials.isVerified), desc(testimonials.createdAt))
    .limit(limit);
}

export async function listPublishedFaqs(db: DbOrTx, orgId: string, opts: { category?: string | null; assistantOnly?: boolean } = {}) {
  return db
    .select()
    .from(faqs)
    .where(
      and(
        eq(faqs.orgId, orgId),
        eq(faqs.isPublished, true),
        opts.category ? eq(faqs.category, opts.category) : undefined,
        opts.assistantOnly ? eq(faqs.approvedForAssistant, true) : undefined,
      ),
    )
    .orderBy(asc(faqs.position));
}

export async function listPublishedPosts(db: DbOrTx, orgId: string) {
  return db
    .select()
    .from(blogPosts)
    .where(and(eq(blogPosts.orgId, orgId), eq(blogPosts.status, "published"), lte(blogPosts.publishedAt, new Date())))
    .orderBy(desc(blogPosts.publishedAt));
}

export async function getPublishedPost(db: DbOrTx, orgId: string, slug: string) {
  const [row] = await db
    .select()
    .from(blogPosts)
    .where(and(eq(blogPosts.orgId, orgId), eq(blogPosts.slug, slug), eq(blogPosts.status, "published"), lte(blogPosts.publishedAt, new Date())))
    .limit(1);
  return row ?? null;
}

/** Only guidance a person has verified and published, with its source. */
export async function listPublishedTintGuidance(db: DbOrTx, orgId: string) {
  return db
    .select()
    .from(tintLawGuidance)
    .where(and(eq(tintLawGuidance.orgId, orgId), eq(tintLawGuidance.status, "published")))
    .orderBy(asc(tintLawGuidance.jurisdiction));
}

export async function listPublishedServiceAreas(db: DbOrTx, orgId: string) {
  return db.select().from(serviceAreas).where(and(eq(serviceAreas.orgId, orgId), eq(serviceAreas.isPublished, true))).orderBy(asc(serviceAreas.name));
}

export async function getPublishedServiceArea(db: DbOrTx, orgId: string, slug: string) {
  const [row] = await db
    .select()
    .from(serviceAreas)
    .where(and(eq(serviceAreas.orgId, orgId), eq(serviceAreas.slug, slug), eq(serviceAreas.isPublished, true)))
    .limit(1);
  return row ?? null;
}

/* ─────────────────────────────── Hours ─────────────────────────────── */

export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** Display order Monday → Sunday. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

export function formatClock(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

export function hoursLabel(day: { open: string; close: string } | null | undefined) {
  return day ? `${formatClock(day.open)} – ${formatClock(day.close)}` : "Closed";
}

/** Groups consecutive days with identical hours: "Mon – Fri · 8:00 AM – 6:00 PM". */
export function compactHours(hours: WeeklyHours) {
  const out: { days: string; label: string }[] = [];
  let start = WEEK_ORDER[0];
  let prev = start;
  const key = (d: number) => hoursLabel(hours[String(d)]);
  const short = (d: number) => WEEKDAY_NAMES[d].slice(0, 3);
  for (let i = 1; i <= WEEK_ORDER.length; i++) {
    const d = WEEK_ORDER[i];
    if (d !== undefined && key(d) === key(start)) {
      prev = d;
      continue;
    }
    out.push({ days: start === prev ? short(start) : `${short(start)} – ${short(prev)}`, label: key(start) });
    if (d !== undefined) start = prev = d;
  }
  return out;
}

/** Short generic zone name, e.g. "CT". */
export function zoneLabel(timeZone: string) {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "shortGeneric" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName");
    return part?.value ?? timeZone;
  } catch {
    return timeZone;
  }
}

/** Open/closed right now in the location's own time zone. */
export function openStatus(hours: WeeklyHours, timeZone: string, now = new Date()) {
  const p = zonedParts(now, timeZone);
  const minutes = p.hour * 60 + p.minute;
  const toMin = (s: string) => {
    const [h, m] = s.split(":").map(Number);
    return h * 60 + m;
  };
  const today = hours[String(p.weekday)];
  if (today && minutes >= toMin(today.open) && minutes < toMin(today.close)) {
    return { open: true, today: p.weekday, label: `Open now · until ${formatClock(today.close)}` };
  }
  if (today && minutes < toMin(today.open)) return { open: false, today: p.weekday, label: `Closed · opens ${formatClock(today.open)}` };
  for (let i = 1; i <= 7; i++) {
    const wd = (p.weekday + i) % 7;
    const d = hours[String(wd)];
    if (d) return { open: false, today: p.weekday, label: `Closed · opens ${i === 1 ? "tomorrow" : WEEKDAY_NAMES[wd].slice(0, 3)} ${formatClock(d.open)}` };
  }
  return { open: false, today: p.weekday, label: "Closed" };
}

export function locationAddress(l: Pick<SiteLocation, "addressLine1" | "addressLine2" | "city" | "state" | "postalCode">) {
  const street = [l.addressLine1, l.addressLine2].filter(Boolean).join(", ");
  const cityLine = [l.city, [l.state, l.postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return { street, cityLine, full: [street, cityLine].filter(Boolean).join(", ") };
}

export function mapsUrl(l: Pick<SiteLocation, "addressLine1" | "addressLine2" | "city" | "state" | "postalCode" | "name">) {
  const q = locationAddress(l).full || l.name;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

/* ─────────────────────────────── Website inquiries ─────────────────────────────── */

export const INQUIRY_TOPICS = [
  { value: "automotive", label: "Automotive window tint", category: "automotive", customerType: "individual" },
  { value: "residential", label: "Residential window film", category: "residential", customerType: "residential" },
  { value: "commercial", label: "Commercial window film", category: "commercial", customerType: "commercial" },
  { value: "fleet", label: "Fleet or dealership account", category: "fleet", customerType: "fleet" },
  { value: "warranty", label: "Warranty question", category: "warranty", customerType: "individual" },
  { value: "other", label: "Something else", category: "general", customerType: "individual" },
] as const;

export type InquiryTopic = (typeof INQUIRY_TOPICS)[number]["value"];

export type InquiryInput = {
  name: string;
  email?: string | null;
  phone?: string | null;
  topic: InquiryTopic;
  message: string;
  preferredContact?: "email" | "sms" | "phone";
  locationId?: string | null;
  marketingEmailOptIn?: boolean;
  marketingSmsOptIn?: boolean;
  utm?: Record<string, string>;
  ip?: string | null;
  source: "website" | "assistant";
};

export function splitName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return { firstName: parts[0] ?? null, lastName: parts.slice(1).join(" ") || null };
}

/** Customer + lead + inbox message for a public inquiry. Call inside a transaction. */
export async function submitInquiry(db: DbOrTx, orgId: string, input: InquiryInput) {
  const topic = INQUIRY_TOPICS.find((t) => t.value === input.topic) ?? INQUIRY_TOPICS[INQUIRY_TOPICS.length - 1];
  const { firstName, lastName } = splitName(input.name);
  const { customer, created } = await findOrCreateCustomer(
    db,
    orgId,
    {
      firstName,
      lastName,
      email: input.email ?? null,
      phone: input.phone ?? null,
      type: topic.customerType,
      locationId: input.locationId ?? null,
      leadSource: input.source,
      marketingEmailOptIn: input.marketingEmailOptIn ?? false,
      marketingSmsOptIn: input.marketingSmsOptIn ?? false,
    },
    { source: input.source, ip: input.ip ?? null },
  );
  if (created && input.preferredContact) await db.update(customers).set({ preferredContact: input.preferredContact }).where(eq(customers.id, customer.id));
  const via = input.source === "assistant" ? "Website assistant" : "Website inquiry";
  const { lead } = await captureLead(db, orgId, {
    customerId: customer.id,
    title: `${via} — ${topic.label}`,
    serviceCategory: topic.category,
    source: input.source,
    locationId: input.locationId ?? null,
    utm: input.utm,
    notes: input.message,
  });
  const contactPref = input.preferredContact ? `\n\nPreferred contact: ${input.preferredContact === "sms" ? "text message" : input.preferredContact}` : "";
  await recordInbound(db, {
    orgId,
    customerId: customer.id,
    leadId: lead.id,
    channel: "web",
    from: input.email || input.phone || input.name,
    subject: `${via}: ${topic.label}`,
    body: `${input.message}${contactPref}`,
  });
  return { customerId: customer.id, leadId: lead.id, createdCustomer: created };
}
