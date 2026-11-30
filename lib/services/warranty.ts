import { and, eq, desc, inArray } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import {
  filmManufacturers,
  filmProducts,
  filmRolls,
  inventoryTransactions,
  invoices,
  jobAssignments,
  jobs,
  warranties,
  warrantyClaimEvents,
  warrantyClaims,
  type ClaimStatus,
} from "@/lib/db/schema";
import { conflict, notFound } from "@/lib/errors";
import { getSetting } from "@/lib/settings";
import { logActivity, nextNumber, notify } from "./core";
import { emitEvent } from "./automation";

function addMonths(dateKey: string, months: number) {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + months, d));
  return dt.toISOString().slice(0, 10);
}

/** Idempotent: one warranty per job (unique index). Never claims manufacturer registration. */
export async function issueWarrantyForJob(db: DbOrTx, orgId: string, jobId: string) {
  const [existing] = await db.select().from(warranties).where(eq(warranties.jobId, jobId)).limit(1);
  if (existing) return existing;
  const [job] = await db.select().from(jobs).where(and(eq(jobs.id, jobId), eq(jobs.orgId, orgId))).limit(1);
  if (!job) throw notFound("Job");
  const film = job.filmProductId ? (await db.select().from(filmProducts).where(eq(filmProducts.id, job.filmProductId)).limit(1))[0] : null;
  const mfr = film?.manufacturerId ? (await db.select().from(filmManufacturers).where(eq(filmManufacturers.id, film.manufacturerId)).limit(1))[0] : null;
  const [lead] = await db.select().from(jobAssignments).where(eq(jobAssignments.jobId, job.id)).limit(1);
  const lots = await db
    .select({ lot: filmRolls.lotNumber })
    .from(inventoryTransactions)
    .innerJoin(filmRolls, eq(filmRolls.id, inventoryTransactions.rollId))
    .where(and(eq(inventoryTransactions.jobId, job.id), eq(inventoryTransactions.type, "consume")));
  const [inv] = await db.select().from(invoices).where(and(eq(invoices.jobId, job.id), inArray(invoices.kind, ["final", "standard"]))).limit(1);
  const policies = await getSetting(db, orgId, "policies");
  const installedOn = (job.completedAt ?? new Date()).toISOString().slice(0, 10);
  const months = film?.warrantyMonths ?? null;
  const [w] = await db
    .insert(warranties)
    .values({
      orgId,
      number: await nextNumber(db, orgId, "warranty"),
      customerId: job.customerId,
      vehicleId: job.vehicleId,
      propertyId: job.propertyId,
      jobId: job.id,
      invoiceId: inv?.id ?? null,
      locationId: job.locationId,
      installerId: lead?.userId ?? null,
      filmProductId: film?.id ?? null,
      manufacturerName: mfr?.name ?? film?.brand ?? null,
      productSeries: film?.series ?? film?.name ?? null,
      filmType: film?.technology ?? null,
      vlt: job.vlt,
      coverage: job.coverage,
      lotNumber: Array.from(new Set(lots.map((l) => l.lot).filter(Boolean))).join(", ") || null,
      installedOn,
      durationMonths: months,
      expiresOn: months ? addMonths(installedOn, months) : null,
      terms: [film?.warrantyLabel, film?.warrantyTerms, policies.warrantyPolicy].filter(Boolean).join("\n\n") || null,
      exclusions: "Damage from improper cleaning, abrasives, impact, vandalism, or glass breakage; installations by others. See full warranty terms.",
    })
    .onConflictDoNothing()
    .returning();
  if (!w) return (await db.select().from(warranties).where(eq(warranties.jobId, jobId)).limit(1))[0]!;
  await logActivity(db, { orgId, type: "warranty.issued", summary: `Warranty ${w.number} issued`, customerId: job.customerId, jobId: job.id });
  await emitEvent(db, { orgId, type: "warranty.issued", entityType: "warranty", entityId: w.id, payload: { warrantyId: w.id, customerId: job.customerId, jobId: job.id } });
  return w;
}

export async function submitClaim(db: DbOrTx, input: { orgId: string; warrantyId: string; customerId: string; issueType: string; description: string; userId?: string | null }) {
  const [w] = await db.select().from(warranties).where(and(eq(warranties.id, input.warrantyId), eq(warranties.orgId, input.orgId), eq(warranties.customerId, input.customerId))).limit(1);
  if (!w) throw notFound("Warranty");
  if (w.status === "void") throw conflict("This warranty is void.");
  const [c] = await db
    .insert(warrantyClaims)
    .values({ orgId: input.orgId, number: await nextNumber(db, input.orgId, "claim"), warrantyId: w.id, customerId: input.customerId, issueType: input.issueType, description: input.description })
    .returning();
  await db.insert(warrantyClaimEvents).values({ claimId: c.id, status: "submitted", note: "Claim submitted", userId: input.userId ?? null });
  await notify(db, { orgId: input.orgId, title: `Warranty claim ${c.number} submitted`, body: input.issueType, link: `/admin/warranties/claims/${c.id}`, roleKeys: ["owner", "manager"], level: "warning" });
  await emitEvent(db, { orgId: input.orgId, type: "warranty_claim.submitted", entityType: "warranty_claim", entityId: c.id, payload: { claimId: c.id, warrantyId: w.id, customerId: input.customerId } });
  return c;
}

const CLAIM_FLOW: Record<ClaimStatus, ClaimStatus[]> = {
  submitted: ["under_review", "denied"],
  under_review: ["inspection_scheduled", "approved", "denied", "awaiting_manufacturer"],
  inspection_scheduled: ["approved", "denied", "awaiting_manufacturer"],
  awaiting_manufacturer: ["approved", "denied"],
  approved: ["replacement_scheduled", "resolved"],
  replacement_scheduled: ["resolved"],
  denied: ["under_review"],
  resolved: [],
};

export function nextClaimStatuses(s: ClaimStatus) {
  return CLAIM_FLOW[s];
}

export async function updateClaim(db: DbOrTx, actor: { orgId: string; userId: string }, claimId: string, status: ClaimStatus, note: string | null, customerVisible: boolean) {
  const [c] = await db.select().from(warrantyClaims).where(and(eq(warrantyClaims.id, claimId), eq(warrantyClaims.orgId, actor.orgId))).limit(1);
  if (!c) throw notFound("Claim");
  if (!CLAIM_FLOW[c.status].includes(status)) throw conflict(`Cannot move a claim from ${c.status} to ${status}.`);
  const decision = status === "approved" || status === "denied";
  await db
    .update(warrantyClaims)
    .set({ status, updatedAt: new Date(), ...(decision ? { decisionNote: note, decidedBy: actor.userId, decidedAt: new Date() } : {}) })
    .where(eq(warrantyClaims.id, c.id));
  await db.insert(warrantyClaimEvents).values({ claimId: c.id, status, note, userId: actor.userId, customerVisible });
  return c;
}

export async function createReplacementJob(db: DbOrTx, actor: { orgId: string; userId: string }, claimId: string) {
  const [c] = await db.select().from(warrantyClaims).where(and(eq(warrantyClaims.id, claimId), eq(warrantyClaims.orgId, actor.orgId))).limit(1);
  if (!c) throw notFound("Claim");
  if (c.status !== "approved") throw conflict("Approve the claim before creating a replacement job.");
  if (c.replacementJobId) return c.replacementJobId;
  const [w] = await db.select().from(warranties).where(eq(warranties.id, c.warrantyId)).limit(1);
  const [orig] = w?.jobId ? await db.select().from(jobs).where(eq(jobs.id, w.jobId)).limit(1) : [];
  const [job] = await db
    .insert(jobs)
    .values({
      orgId: actor.orgId,
      locationId: orig?.locationId ?? w!.locationId!,
      number: await nextNumber(db, actor.orgId, "job"),
      kind: "warranty",
      status: "pending",
      customerId: c.customerId,
      vehicleId: w?.vehicleId ?? null,
      propertyId: w?.propertyId ?? null,
      warrantyClaimId: c.id,
      title: `Warranty replacement — claim ${c.number}`,
      instructions: c.description,
      coverage: w?.coverage ?? [],
      filmProductId: w?.filmProductId ?? null,
      vlt: w?.vlt ?? null,
      priceTotalCents: 0,
    })
    .returning();
  await db.update(warrantyClaims).set({ replacementJobId: job.id, status: "replacement_scheduled", updatedAt: new Date() }).where(eq(warrantyClaims.id, c.id));
  await db.insert(warrantyClaimEvents).values({ claimId: c.id, status: "replacement_scheduled", note: `Replacement job ${job.number} created`, userId: actor.userId });
  return job.id;
}

export async function claimTimeline(db: DbOrTx, claimId: string, customerOnly = false) {
  const rows = await db.select().from(warrantyClaimEvents).where(eq(warrantyClaimEvents.claimId, claimId)).orderBy(desc(warrantyClaimEvents.createdAt));
  return customerOnly ? rows.filter((r) => r.customerVisible) : rows;
}
