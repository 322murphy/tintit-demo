import { and, asc, desc, eq, gte, inArray, isNull, ne, notInArray, or, sql } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import {
  appointments,
  checkoutSessions,
  conversations,
  customers,
  estimates,
  filmProducts,
  invoices,
  jobs,
  leads,
  locations,
  messages,
  properties,
  referrals,
  users,
  vehicles,
  warranties,
  warrantyClaims,
  type JobStatus,
} from "@/lib/db/schema";
import { resolveToken } from "@/lib/auth/tokens";
import { getSettings } from "@/lib/settings";
import { getPublicOrg } from "./core";
import { estimateIsExpired, getEstimateFull } from "./estimates";
import { balanceOf, invoiceWithItems } from "./billing";
import { ACTIVE_APPOINTMENT } from "./booking";
import { FILM_TECHNOLOGY_LABELS } from "@/lib/catalog/coverage";

const first = <T>(rows: T[]): T | null => rows[0] ?? null;

/* ───────────────────────────── Shared shop contact ───────────────────────────── */

export async function shopContact(db: DbOrTx, orgId?: string) {
  const id = orgId ?? (await getPublicOrg(db)).id;
  const s = await getSettings(db, id);
  const loc = first(await db.select().from(locations).where(and(eq(locations.orgId, id), eq(locations.isActive, true))).orderBy(asc(locations.name)).limit(1));
  return {
    orgId: id,
    name: s.company.name,
    phone: s.company.phone || loc?.phone || "",
    email: s.company.email || loc?.email || "",
    website: s.company.website,
    logoUrl: s.company.logoUrl || "/brand/tint-it-logo.png",
    timezone: s.regional.timezone,
    settings: s,
  };
}

export type ShopContact = Awaited<ReturnType<typeof shopContact>>;

/* ───────────────────────────── Guest documents ───────────────────────────── */

export async function loadEstimateDoc(db: DbOrTx, raw: string) {
  const tok = await resolveToken(db, raw, "estimate");
  if (!tok?.entityId) return null;
  const full = await getEstimateFull(db, tok.orgId, tok.entityId).catch(() => null);
  if (!full) return null;
  const job = first(await db.select().from(jobs).where(eq(jobs.estimateId, full.estimate.id)).limit(1));
  const appt = first(job ? await db.select().from(appointments).where(and(eq(appointments.jobId, job.id), inArray(appointments.status, ACTIVE_APPOINTMENT))).orderBy(desc(appointments.createdAt)).limit(1) : []);
  return { orgId: tok.orgId, ...full, job, appointment: appt, expired: estimateIsExpired(full.estimate) };
}

export async function loadInvoiceDoc(db: DbOrTx, raw: string) {
  const tok = await resolveToken(db, raw, "invoice");
  if (!tok?.entityId) return null;
  const full = await invoiceWithItems(db, tok.orgId, tok.entityId).catch(() => null);
  if (!full) return null;
  const inv = full.invoice;
  const location = first(inv.locationId ? await db.select().from(locations).where(eq(locations.id, inv.locationId)).limit(1) : []);
  const job = first(inv.jobId ? await db.select().from(jobs).where(eq(jobs.id, inv.jobId)).limit(1) : []);
  const vehicle = first(job?.vehicleId ? await db.select().from(vehicles).where(eq(vehicles.id, job.vehicleId)).limit(1) : []);
  const appt = first(
    job
      ? await db
          .select()
          .from(appointments)
          .where(and(eq(appointments.jobId, job.id), inArray(appointments.status, [...ACTIVE_APPOINTMENT, "completed"])))
          .orderBy(desc(appointments.createdAt))
          .limit(1)
      : [],
  );
  const latestSession = first(await db.select().from(checkoutSessions).where(eq(checkoutSessions.invoiceId, inv.id)).orderBy(desc(checkoutSessions.createdAt)).limit(1));
  return { orgId: tok.orgId, ...full, location, job, vehicle, appointment: appt, latestSession };
}

export async function loadBookingDoc(db: DbOrTx, raw: string) {
  const tok = await resolveToken(db, raw, "booking");
  if (!tok?.entityId) return null;
  const row = first(await db
    .select({ a: appointments, l: locations })
    .from(appointments)
    .innerJoin(locations, eq(locations.id, appointments.locationId))
    .where(and(eq(appointments.id, tok.entityId), eq(appointments.orgId, tok.orgId)))
    .limit(1));
  if (!row) return null;
  const a = row.a;
  const customer = first(a.customerId ? await db.select().from(customers).where(eq(customers.id, a.customerId)).limit(1) : []);
  const vehicle = first(a.vehicleId ? await db.select().from(vehicles).where(eq(vehicles.id, a.vehicleId)).limit(1) : []);
  const property = first(a.propertyId ? await db.select().from(properties).where(eq(properties.id, a.propertyId)).limit(1) : []);
  const deposit = first(a.jobId ? await db.select().from(invoices).where(and(eq(invoices.jobId, a.jobId), eq(invoices.kind, "deposit"), ne(invoices.status, "void"))).limit(1) : []);
  const policies = (await getSettings(db, tok.orgId)).policies;
  return { orgId: tok.orgId, appointment: a, location: row.l, customer: customer ?? null, vehicle: vehicle ?? null, property: property ?? null, deposit: deposit ?? null, depositBalanceCents: deposit ? balanceOf(deposit) : 0, policies };
}

export async function loadWarrantyDoc(db: DbOrTx, raw: string) {
  const tok = await resolveToken(db, raw, "warranty");
  if (!tok?.entityId) return null;
  const w = first(await db.select().from(warranties).where(and(eq(warranties.id, tok.entityId), eq(warranties.orgId, tok.orgId))).limit(1));
  if (!w) return null;
  const customer = first(await db.select().from(customers).where(eq(customers.id, w.customerId)).limit(1));
  const vehicle = first(w.vehicleId ? await db.select().from(vehicles).where(eq(vehicles.id, w.vehicleId)).limit(1) : []);
  const property = first(w.propertyId ? await db.select().from(properties).where(eq(properties.id, w.propertyId)).limit(1) : []);
  const film = first(w.filmProductId ? await db.select().from(filmProducts).where(eq(filmProducts.id, w.filmProductId)).limit(1) : []);
  const location = first(w.locationId ? await db.select().from(locations).where(eq(locations.id, w.locationId)).limit(1) : []);
  const installer = first(w.installerId ? await db.select({ name: users.name }).from(users).where(eq(users.id, w.installerId)).limit(1) : []);
  const job = first(w.jobId ? await db.select({ number: jobs.number }).from(jobs).where(eq(jobs.id, w.jobId)).limit(1) : []);
  return {
    orgId: tok.orgId,
    warranty: w,
    customer: customer ?? null,
    vehicle: vehicle ?? null,
    property: property ?? null,
    film: film ?? null,
    technologyLabel: w.filmType ? (FILM_TECHNOLOGY_LABELS[w.filmType] ?? w.filmType) : null,
    location: location ?? null,
    installerFirstName: installer?.name.split(/\s+/)[0] ?? null,
    jobNumber: job?.number ?? null,
  };
}

/* ───────────────────────────── Customer portal ───────────────────────────── */

/** Customer-friendly progress: six stages instead of the shop's internal workflow. */
export const JOB_STAGES = ["Booked", "Checked in", "Prep", "Installing", "Quality check", "Ready"] as const;

export function jobStageIndex(status: JobStatus) {
  switch (status) {
    case "pending":
    case "awaiting_deposit":
    case "scheduled":
      return 0;
    case "checked_in":
    case "inspection_complete":
      return 1;
    case "ready_for_production":
    case "tint_removal":
    case "preparation":
      return 2;
    case "installation":
    case "correction_required":
      return 3;
    case "quality_inspection":
      return 4;
    case "completed":
    case "ready_for_pickup":
      return 5;
    case "delivered":
    case "closed":
      return 6;
    default:
      return -1;
  }
}

const OPEN_INVOICE = ["sent", "unpaid", "partially_paid", "overdue"] as const;

export async function portalDashboard(db: DbOrTx, orgId: string, customerId: string) {
  const now = new Date();
  const upcoming = await db
    .select({ a: appointments, l: locations })
    .from(appointments)
    .innerJoin(locations, eq(locations.id, appointments.locationId))
    .where(and(eq(appointments.orgId, orgId), eq(appointments.customerId, customerId), inArray(appointments.status, ACTIVE_APPOINTMENT), gte(appointments.endsAt, now)))
    .orderBy(asc(appointments.startsAt))
    .limit(5);
  const openEstimates = (
    await db
      .select()
      .from(estimates)
      .where(and(eq(estimates.orgId, orgId), eq(estimates.customerId, customerId), inArray(estimates.status, ["sent", "viewed"]), eq(estimates.requiresReview, false)))
      .orderBy(desc(estimates.createdAt))
      .limit(5)
  ).filter((e) => !estimateIsExpired(e));
  const dueInvoices = (
    await db
      .select()
      .from(invoices)
      .where(and(eq(invoices.orgId, orgId), eq(invoices.customerId, customerId), inArray(invoices.status, [...OPEN_INVOICE])))
      .orderBy(asc(invoices.dueAt))
  ).filter((i) => balanceOf(i) > 0);
  const activeJobs = await db
    .select({ j: jobs, v: vehicles })
    .from(jobs)
    .leftJoin(vehicles, eq(vehicles.id, jobs.vehicleId))
    .where(and(eq(jobs.orgId, orgId), eq(jobs.customerId, customerId), notInArray(jobs.status, ["delivered", "closed", "cancelled"])))
    .orderBy(desc(jobs.createdAt))
    .limit(5);
  const myWarranties = await db
    .select({ w: warranties, v: vehicles })
    .from(warranties)
    .leftJoin(vehicles, eq(vehicles.id, warranties.vehicleId))
    .where(and(eq(warranties.orgId, orgId), eq(warranties.customerId, customerId)))
    .orderBy(desc(warranties.installedOn))
    .limit(4);
  return { upcoming, openEstimates, dueInvoices, activeJobs, warranties: myWarranties };
}

export async function portalCustomer(db: DbOrTx, orgId: string, customerId: string) {
  const c = first(await db.select().from(customers).where(and(eq(customers.id, customerId), eq(customers.orgId, orgId))).limit(1));
  return c ?? null;
}

export async function customerVehicles(db: DbOrTx, orgId: string, customerId: string) {
  return db.select().from(vehicles).where(and(eq(vehicles.orgId, orgId), eq(vehicles.customerId, customerId))).orderBy(desc(vehicles.createdAt));
}

export async function customerProperties(db: DbOrTx, orgId: string, customerId: string) {
  return db.select().from(properties).where(and(eq(properties.orgId, orgId), eq(properties.customerId, customerId))).orderBy(desc(properties.createdAt));
}

export async function customerEstimates(db: DbOrTx, orgId: string, customerId: string) {
  return db
    .select({ e: estimates, v: vehicles })
    .from(estimates)
    .leftJoin(vehicles, eq(vehicles.id, estimates.vehicleId))
    .where(and(eq(estimates.orgId, orgId), eq(estimates.customerId, customerId), notInArray(estimates.status, ["superseded"])))
    .orderBy(desc(estimates.createdAt));
}

export async function customerInvoices(db: DbOrTx, orgId: string, customerId: string) {
  return db
    .select()
    .from(invoices)
    .where(and(eq(invoices.orgId, orgId), eq(invoices.customerId, customerId), notInArray(invoices.status, ["draft"])))
    .orderBy(desc(invoices.createdAt));
}

export async function customerAppointments(db: DbOrTx, orgId: string, customerId: string) {
  return db
    .select({ a: appointments, l: locations, v: vehicles })
    .from(appointments)
    .innerJoin(locations, eq(locations.id, appointments.locationId))
    .leftJoin(vehicles, eq(vehicles.id, appointments.vehicleId))
    .where(and(eq(appointments.orgId, orgId), eq(appointments.customerId, customerId), notInArray(appointments.status, ["expired"])))
    .orderBy(desc(appointments.startsAt));
}

export async function customerJobs(db: DbOrTx, orgId: string, customerId: string) {
  return db
    .select({ j: jobs, v: vehicles, f: filmProducts })
    .from(jobs)
    .leftJoin(vehicles, eq(vehicles.id, jobs.vehicleId))
    .leftJoin(filmProducts, eq(filmProducts.id, jobs.filmProductId))
    .where(and(eq(jobs.orgId, orgId), eq(jobs.customerId, customerId)))
    .orderBy(desc(jobs.createdAt));
}

export async function customerWarranties(db: DbOrTx, orgId: string, customerId: string) {
  const rows = await db
    .select({ w: warranties, v: vehicles, p: properties })
    .from(warranties)
    .leftJoin(vehicles, eq(vehicles.id, warranties.vehicleId))
    .leftJoin(properties, eq(properties.id, warranties.propertyId))
    .where(and(eq(warranties.orgId, orgId), eq(warranties.customerId, customerId)))
    .orderBy(desc(warranties.installedOn));
  const claims = rows.length
    ? await db
        .select()
        .from(warrantyClaims)
        .where(and(eq(warrantyClaims.orgId, orgId), eq(warrantyClaims.customerId, customerId)))
        .orderBy(desc(warrantyClaims.createdAt))
    : [];
  return { warranties: rows, claims };
}

export async function customerLeads(db: DbOrTx, orgId: string, customerId: string) {
  return db
    .select()
    .from(leads)
    .where(and(eq(leads.orgId, orgId), eq(leads.customerId, customerId)))
    .orderBy(desc(leads.createdAt))
    .limit(20);
}

/** Customer-visible thread: inbound/outbound messages only, never internal notes. */
export async function customerThread(db: DbOrTx, orgId: string, customerId: string) {
  return db
    .select({ m: messages })
    .from(messages)
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .where(and(eq(conversations.orgId, orgId), eq(conversations.customerId, customerId), inArray(messages.direction, ["inbound", "outbound"]), ne(messages.channel, "note")))
    .orderBy(asc(messages.createdAt))
    .limit(200);
}

export async function customerReferrals(db: DbOrTx, orgId: string, customerId: string) {
  return db
    .select({ r: referrals, c: customers })
    .from(referrals)
    .leftJoin(customers, eq(customers.id, referrals.referredCustomerId))
    .where(and(eq(referrals.orgId, orgId), eq(referrals.referrerCustomerId, customerId)))
    .orderBy(desc(referrals.createdAt));
}

/** Portal sign-in lookup: active, unmerged customer by email (case-insensitive). */
export async function findPortalCustomer(db: DbOrTx, orgId: string, email: string) {
  const rows = await db
    .select()
    .from(customers)
    .where(and(eq(customers.orgId, orgId), eq(sql`lower(${customers.email})`, email.toLowerCase()), isNull(customers.deletedAt), isNull(customers.mergedIntoId)))
    .orderBy(asc(customers.createdAt))
    .limit(5);
  if (!rows.length) return null;
  const linked = await db
    .select()
    .from(users)
    .where(and(eq(users.orgId, orgId), eq(users.kind, "customer"), or(eq(sql`lower(${users.email})`, email.toLowerCase()), inArray(users.customerId, rows.map((r) => r.id)))))
    .limit(1);
  const customer = (linked[0]?.customerId && rows.find((r) => r.id === linked[0].customerId)) || rows[0];
  return { customer, user: linked[0] ?? null };
}
