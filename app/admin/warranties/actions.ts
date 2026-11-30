"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, type DbOrTx } from "@/lib/db";
import { warranties, warrantyClaims, type ClaimStatus } from "@/lib/db/schema";
import { staffAction, canAccessLocation, type Ctx } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { createReplacementJob, updateClaim } from "@/lib/services/warranty";
import { audit, logActivity } from "@/lib/services/core";
import { saveUpload } from "@/lib/services/files";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { kickJobs } from "@/lib/jobs-runner";

const CLAIM_STATUSES = ["submitted", "under_review", "inspection_scheduled", "approved", "denied", "awaiting_manufacturer", "replacement_scheduled", "resolved"] as const satisfies readonly ClaimStatus[];

async function scopedWarranty(db: DbOrTx, ctx: Ctx, id: string) {
  const [w] = await db.select().from(warranties).where(and(eq(warranties.id, id), eq(warranties.orgId, ctx.orgId))).limit(1);
  if (!w) throw notFound("Warranty");
  if (!canAccessLocation(ctx, w.locationId)) throw forbidden();
  return w;
}

async function scopedClaim(db: DbOrTx, ctx: Ctx, id: string) {
  const [c] = await db.select().from(warrantyClaims).where(and(eq(warrantyClaims.id, id), eq(warrantyClaims.orgId, ctx.orgId))).limit(1);
  if (!c) throw notFound("Claim");
  const w = await scopedWarranty(db, ctx, c.warrantyId);
  return { claim: c, warranty: w };
}

export async function registrationAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ warrantyId: zf.uuid(), status: z.enum(["not_registered", "manual_pending", "registered"]), reference: zf.optStr(120) }), form, async (i) => {
    const ctx = await staffAction("warranties.update");
    if (i.status === "registered" && !i.reference) throw badRequest("Enter the manufacturer's registration reference.", { reference: "Reference required when registered" });
    const db = await getDb();
    const w = await scopedWarranty(db, ctx, i.warrantyId);
    await db.update(warranties).set({ manufacturerRegistrationStatus: i.status, manufacturerRegistrationRef: i.reference }).where(eq(warranties.id, w.id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "warranty.registration", entityType: "warranty", entityId: w.id, summary: `${w.number}: manufacturer registration ${i.status}${i.reference ? ` (${i.reference})` : ""}`, before: { status: w.manufacturerRegistrationStatus, ref: w.manufacturerRegistrationRef }, after: { status: i.status, ref: i.reference } });
    revalidatePath(`/admin/warranties/${w.id}`);
    return { message: "Registration status saved." };
  });
}

export async function voidWarrantyAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ warrantyId: zf.uuid(), reason: zf.req("Reason", 1000) }), form, async ({ warrantyId, reason }) => {
    const ctx = await staffAction(["warranties.update", "warranties.approve"]);
    const db = await getDb();
    const w = await scopedWarranty(db, ctx, warrantyId);
    if (w.status === "void") throw conflict("This warranty is already void.");
    await db.transaction(async (tx) => {
      await tx.update(warranties).set({ status: "void" }).where(eq(warranties.id, w.id));
      await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: "warranty.void", entityType: "warranty", entityId: w.id, summary: `${w.number} voided`, before: { status: w.status }, after: { status: "void" }, reason });
      await logActivity(tx, { orgId: ctx.orgId, type: "warranty.void", summary: `Warranty ${w.number} voided`, body: reason, customerId: w.customerId, jobId: w.jobId, userId: ctx.userId });
    });
    revalidatePath(`/admin/warranties/${w.id}`);
    revalidatePath("/admin/warranties");
    return { message: "Warranty voided." };
  });
}

export async function updateClaimAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ claimId: zf.uuid(), status: z.enum(CLAIM_STATUSES), note: zf.optStr(2000), customerVisible: zf.bool() }), form, async (i) => {
    const ctx = await staffAction("warranties.update");
    if (["approved", "denied"].includes(i.status) && !i.note) throw badRequest("Explain the decision — it's recorded on the claim.", { note: "Decision note required" });
    const db = await getDb();
    const { claim } = await scopedClaim(db, ctx, i.claimId);
    await db.transaction(async (tx) => {
      await updateClaim(tx, ctx, claim.id, i.status, i.note, i.customerVisible);
      await logActivity(tx, { orgId: ctx.orgId, type: "warranty_claim.status", summary: `Claim ${claim.number}: ${claim.status} → ${i.status}`, body: i.note, customerId: claim.customerId, userId: ctx.userId });
      if (["approved", "denied"].includes(i.status)) await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: `warranty_claim.${i.status}`, entityType: "warranty_claim", entityId: claim.id, summary: `Claim ${claim.number} ${i.status}`, reason: i.note });
    });
    revalidatePath(`/admin/warranties/claims/${claim.id}`);
    revalidatePath("/admin/warranties/claims");
    return { message: "Claim updated." };
  });
}

export async function replacementJobAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ claimId: zf.uuid() }), form, async ({ claimId }) => {
    const ctx = await staffAction("warranties.update");
    const db = await getDb();
    const { claim } = await scopedClaim(db, ctx, claimId);
    const jobId = await db.transaction(async (tx) => {
      const id = await createReplacementJob(tx, ctx, claim.id);
      await logActivity(tx, { orgId: ctx.orgId, type: "warranty_claim.replacement", summary: `Replacement job created for claim ${claim.number}`, customerId: claim.customerId, jobId: id, userId: ctx.userId });
      return id;
    });
    kickJobs();
    revalidatePath(`/admin/warranties/claims/${claim.id}`);
    revalidatePath("/admin/jobs");
    return { message: "Replacement job created.", data: { jobId } };
  });
}

export async function uploadClaimPhotosAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ claimId: zf.uuid(), stage: zf.optStr(20), visibility: z.enum(["internal", "customer"]).default("internal") }), form, async (i) => {
    const ctx = await staffAction("warranties.update");
    const db = await getDb();
    const { claim } = await scopedClaim(db, ctx, i.claimId);
    const picked = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    if (!picked.length) throw badRequest("Choose at least one photo.");
    if (picked.length > 12) throw badRequest("Upload up to 12 photos at a time.");
    for (const file of picked) await saveUpload(db, { orgId: ctx.orgId, userId: ctx.userId, entityType: "warranty_claim", entityId: claim.id, file, stage: i.stage ?? "inspection", visibility: i.visibility });
    revalidatePath(`/admin/warranties/claims/${claim.id}`);
    return { message: `${picked.length} photo${picked.length === 1 ? "" : "s"} added.` };
  });
}
