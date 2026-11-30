"use server";

import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, type DbOrTx } from "@/lib/db";
import { changeOrders, files, filmRolls, inspections, installationBays, jobAssignments, jobItems, jobs, locations, materialReservations, timeEntries, users, type JobStatus } from "@/lib/db/schema";
import { staffAction, canAccessLocation, can, type Ctx } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { addChangeOrder, completeQc, decideChangeOrder, getJob, overrideQc, recordCheckIn, startQc, startTimer, stopTimer, transitionJob, JOB_STATUS_LABELS } from "@/lib/services/jobs";
import { consumeForJob, reserveForJob } from "@/lib/services/inventory";
import { saveUpload } from "@/lib/services/files";
import { audit, logActivity } from "@/lib/services/core";
import { techniciansAt } from "@/lib/services/calendar";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { zonedToUtc } from "@/lib/dates";
import { kickJobs } from "@/lib/jobs-runner";

const JOB_STATUSES = Object.keys(JOB_STATUS_LABELS) as [JobStatus, ...JobStatus[]];

async function scopedJob(db: DbOrTx, ctx: Ctx, jobId: string) {
  const job = await getJob(db, ctx.orgId, jobId);
  if (!canAccessLocation(ctx, job.locationId)) throw forbidden();
  return job;
}

const actor = (ctx: Ctx) => ({ orgId: ctx.orgId, userId: ctx.userId, canOverride: can(ctx, "jobs.approve") });

function revalidateJob(jobId: string) {
  revalidatePath(`/admin/jobs/${jobId}`);
  revalidatePath("/admin/jobs");
  revalidatePath("/admin/production");
  revalidatePath("/installer");
  revalidatePath(`/installer/jobs/${jobId}`);
}

/** Normal-flow status change. Moving into quality inspection opens the QC checklist. */
export async function transitionJobAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ jobId: zf.uuid(), to: z.enum(JOB_STATUSES) }), form, async ({ jobId, to }) => {
    const ctx = await staffAction("jobs.update");
    const db = await getDb();
    const job = await scopedJob(db, ctx, jobId);
    await db.transaction(async (tx) => {
      if (to === "quality_inspection" && job.status === "installation") await startQc(tx, actor(ctx), job.id);
      else await transitionJob(tx, actor(ctx), job.id, to);
    });
    kickJobs();
    revalidateJob(job.id);
    return { message: `${job.number} moved to ${JOB_STATUS_LABELS[to]}.` };
  });
}

export async function overrideJobStatusAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ jobId: zf.uuid(), to: z.enum(JOB_STATUSES), reason: zf.req("Reason", 1000) }), form, async ({ jobId, to, reason }) => {
    const ctx = await staffAction(["jobs.update", "jobs.approve"]);
    const db = await getDb();
    const job = await scopedJob(db, ctx, jobId);
    await db.transaction(async (tx) => transitionJob(tx, actor(ctx), job.id, to, { override: true, reason }));
    kickJobs();
    revalidateJob(job.id);
    return { message: `${job.number} moved to ${JOB_STATUS_LABELS[to]}. Override recorded in the audit log.` };
  });
}

export async function saveJobDetailsAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({ jobId: zf.uuid(), instructions: zf.optStr(4000), customerNotes: zf.optStr(4000), internalNotes: zf.optStr(4000), priority: z.enum(["normal", "rush"]), bayId: zf.optUuid(), poNumber: zf.optStr(60) }),
    form,
    async (i) => {
      const ctx = await staffAction("jobs.update");
      const db = await getDb();
      const job = await scopedJob(db, ctx, i.jobId);
      if (i.bayId) {
        const [bay] = await db.select({ id: installationBays.id }).from(installationBays).where(and(eq(installationBays.id, i.bayId), eq(installationBays.locationId, job.locationId))).limit(1);
        if (!bay) throw badRequest("Choose a bay at this job's location.", { bayId: "Invalid bay" });
      }
      const patch = { instructions: i.instructions, customerNotes: i.customerNotes, internalNotes: i.internalNotes, priority: i.priority, bayId: i.bayId, poNumber: i.poNumber, updatedAt: new Date() };
      await db.update(jobs).set(patch).where(eq(jobs.id, job.id));
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "job.update", entityType: "job", entityId: job.id, summary: `${job.number} details updated`, before: { instructions: job.instructions, customerNotes: job.customerNotes, internalNotes: job.internalNotes, priority: job.priority, bayId: job.bayId, poNumber: job.poNumber }, after: patch });
      revalidateJob(job.id);
      return { message: "Job details saved." };
    },
  );
}

export async function addCrewAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ jobId: zf.uuid(), userId: z.string().uuid("Choose a team member"), role: z.enum(["lead", "installer", "sales"]) }), form, async (i) => {
    const ctx = await staffAction("jobs.update");
    const db = await getDb();
    const job = await scopedJob(db, ctx, i.jobId);
    const [u] = await db.select().from(users).where(and(eq(users.id, i.userId), eq(users.orgId, ctx.orgId), eq(users.kind, "staff"), eq(users.isActive, true))).limit(1);
    if (!u) throw notFound("Team member");
    if (i.role !== "sales" && !(await techniciansAt(db, ctx.orgId, job.locationId)).some((t) => t.id === u.id)) throw badRequest(`${u.name} is not an installer at this location.`, { userId: "Not an installer here" });
    await db.transaction(async (tx) => {
      if (i.role === "lead") await tx.update(jobAssignments).set({ role: "installer" }).where(and(eq(jobAssignments.jobId, job.id), eq(jobAssignments.role, "lead")));
      await tx.insert(jobAssignments).values({ jobId: job.id, userId: u.id, role: i.role }).onConflictDoUpdate({ target: [jobAssignments.jobId, jobAssignments.userId], set: { role: i.role } });
      await logActivity(tx, { orgId: ctx.orgId, type: "job.crew", summary: `${u.name} assigned to ${job.number} (${i.role})`, customerId: job.customerId, jobId: job.id, userId: ctx.userId });
    });
    revalidateJob(job.id);
    return { message: `${u.name} added to the crew.` };
  });
}

export async function removeCrewAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ jobId: zf.uuid(), userId: zf.uuid() }), form, async (i) => {
    const ctx = await staffAction("jobs.update");
    const db = await getDb();
    const job = await scopedJob(db, ctx, i.jobId);
    await db.delete(jobAssignments).where(and(eq(jobAssignments.jobId, job.id), eq(jobAssignments.userId, i.userId)));
    await logActivity(db, { orgId: ctx.orgId, type: "job.crew", summary: `Crew member removed from ${job.number}`, customerId: job.customerId, jobId: job.id, userId: ctx.userId });
    revalidateJob(job.id);
    return { message: "Removed from crew." };
  });
}

export async function toggleJobItemAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ itemId: zf.uuid(), complete: zf.bool() }), form, async ({ itemId, complete }) => {
    const ctx = await staffAction("jobs.update");
    const db = await getDb();
    const [item] = await db.select().from(jobItems).where(eq(jobItems.id, itemId)).limit(1);
    if (!item) throw notFound("Job item");
    const job = await scopedJob(db, ctx, item.jobId);
    await db.update(jobItems).set({ isComplete: complete }).where(eq(jobItems.id, item.id));
    revalidateJob(job.id);
    return { message: complete ? "Marked complete." : "Marked incomplete." };
  });
}

const checkInSchema = z.object({
  jobId: zf.uuid(),
  vin: zf.optStr(17),
  plate: zf.optStr(12),
  odometer: zf.optStr(20),
  existingDamage: zf.optStr(2000),
  existingTint: zf.optStr(500),
  glassCondition: zf.optStr(500),
  belongings: zf.optStr(1000),
  filmConfirmed: zf.bool(),
  shadeConfirmed: zf.bool(),
  estimatedCompletion: zf.optStr(10),
  technicianId: zf.optUuid(),
  bayId: zf.optUuid(),
  signatureName: zf.req("Printed name", 120),
  signatureData: z.string().min(1, "The customer's signature is required").max(400_000, "Signature image is too large — clear and sign again"),
  notes: zf.optStr(2000),
});

export async function checkInAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(checkInSchema, form, async (i) => {
    const ctx = await staffAction("jobs.update");
    if (!i.filmConfirmed || !i.shadeConfirmed) throw badRequest("Confirm the film and shade with the customer.", { ...(i.filmConfirmed ? {} : { filmConfirmed: "Confirm the film" }), ...(i.shadeConfirmed ? {} : { shadeConfirmed: "Confirm the shade" }) });
    if (i.vin && !/^[A-HJ-NPR-Z0-9]{17}$/i.test(i.vin)) throw badRequest("VIN must be 17 characters (no I, O or Q).", { vin: "Invalid VIN" });
    if (!i.signatureData.startsWith("data:image/png;base64,")) throw badRequest("Capture the customer's signature.", { signatureData: "Signature required" });
    const db = await getDb();
    const job = await scopedJob(db, ctx, i.jobId);
    if (i.bayId) {
      const [bay] = await db.select({ id: installationBays.id }).from(installationBays).where(and(eq(installationBays.id, i.bayId), eq(installationBays.locationId, job.locationId))).limit(1);
      if (!bay) throw badRequest("Choose a bay at this job's location.", { bayId: "Invalid bay" });
    }
    if (i.technicianId && !(await techniciansAt(db, ctx.orgId, job.locationId)).some((t) => t.id === i.technicianId)) throw badRequest("Choose an installer at this location.", { technicianId: "Invalid technician" });
    await db.transaction(async (tx) => recordCheckIn(tx, actor(ctx), job.id, { ...i, signatureName: i.signatureName }));
    kickJobs();
    revalidateJob(job.id);
    revalidatePath("/admin/calendar");
    return { message: `${job.number} checked in. Inspection complete — ready to move to production.` };
  });
}

export async function uploadJobPhotosAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ jobId: zf.uuid(), stage: z.enum(["checkin", "before", "during", "after"]), visibility: z.enum(["internal", "customer"]).default("internal") }), form, async (i) => {
    const ctx = await staffAction("jobs.update");
    const db = await getDb();
    const job = await scopedJob(db, ctx, i.jobId);
    const picked = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    if (!picked.length) throw badRequest("Choose at least one photo.");
    if (picked.length > 12) throw badRequest("Upload up to 12 photos at a time.");
    const saved = [];
    for (const file of picked) saved.push(await saveUpload(db, { orgId: ctx.orgId, userId: ctx.userId, entityType: "job", entityId: job.id, file, kind: "photo", stage: i.stage, visibility: i.visibility }));
    await logActivity(db, { orgId: ctx.orgId, type: "job.photos", summary: `${saved.length} ${i.stage} photo${saved.length === 1 ? "" : "s"} added to ${job.number}`, customerId: job.customerId, jobId: job.id, userId: ctx.userId });
    revalidateJob(job.id);
    return { message: `${saved.length} photo${saved.length === 1 ? "" : "s"} uploaded.` };
  });
}

export async function setPhotoVisibilityAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ fileId: zf.uuid(), visibility: z.enum(["internal", "customer"]) }), form, async ({ fileId, visibility }) => {
    const ctx = await staffAction("jobs.update");
    const db = await getDb();
    const [f] = await db.select().from(files).where(and(eq(files.id, fileId), eq(files.orgId, ctx.orgId), eq(files.entityType, "job"))).limit(1);
    if (!f) throw notFound("Photo");
    const job = await scopedJob(db, ctx, f.entityId);
    await db.update(files).set({ visibility }).where(eq(files.id, f.id));
    revalidateJob(job.id);
    return { message: visibility === "customer" ? "Now visible to the customer." : "Now internal only." };
  });
}

export async function reserveMaterialAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ jobId: zf.uuid(), itemId: z.string().uuid("Choose an item"), rollId: zf.optUuid(), quantity: z.coerce.number().positive("Enter a quantity") }), form, async (i) => {
    const ctx = await staffAction("jobs.update");
    const db = await getDb();
    const job = await scopedJob(db, ctx, i.jobId);
    if (i.rollId) {
      const [roll] = await db.select().from(filmRolls).where(and(eq(filmRolls.id, i.rollId), eq(filmRolls.orgId, ctx.orgId))).limit(1);
      if (!roll || roll.itemId !== i.itemId || roll.locationId !== job.locationId) throw badRequest("That roll doesn't match the item or location.", { rollId: "Invalid roll" });
    }
    await db.transaction(async (tx) => reserveForJob(tx, { orgId: ctx.orgId, jobId: job.id, itemId: i.itemId, rollId: i.rollId, quantity: i.quantity }));
    revalidateJob(job.id);
    return { message: "Material reserved." };
  });
}

export async function releaseReservationAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ reservationId: zf.uuid() }), form, async ({ reservationId }) => {
    const ctx = await staffAction("jobs.update");
    const db = await getDb();
    const [r] = await db.select().from(materialReservations).where(and(eq(materialReservations.id, reservationId), eq(materialReservations.orgId, ctx.orgId))).limit(1);
    if (!r) throw notFound("Reservation");
    const job = await scopedJob(db, ctx, r.jobId);
    if (r.status !== "active") throw conflict("This reservation is no longer active.");
    await db.update(materialReservations).set({ status: "released" }).where(eq(materialReservations.id, r.id));
    revalidateJob(job.id);
    return { message: "Reservation released." };
  });
}

export async function recordUsageAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({ jobId: zf.uuid(), itemId: zf.optUuid(), rollId: zf.optUuid(), quantity: z.coerce.number().positive("Enter the amount used"), waste: z.coerce.number().min(0).optional().default(0), reason: zf.optStr(300) }),
    form,
    async (i) => {
      const ctx = await staffAction("jobs.update");
      const db = await getDb();
      const job = await scopedJob(db, ctx, i.jobId);
      let itemId = i.itemId;
      if (i.rollId) {
        const [roll] = await db.select().from(filmRolls).where(and(eq(filmRolls.id, i.rollId), eq(filmRolls.orgId, ctx.orgId))).limit(1);
        if (!roll) throw notFound("Film roll");
        if (roll.locationId !== job.locationId) throw badRequest(`Roll ${roll.code} is at another location.`, { rollId: "Roll is at another location" });
        if (["depleted", "damaged", "returned"].includes(roll.status)) throw conflict(`Roll ${roll.code} is ${roll.status}.`);
        itemId = roll.itemId;
      }
      if (!itemId) throw badRequest("Choose a film roll or an item.", { itemId: "Choose a roll or item" });
      const used = await db.transaction(async (tx) => consumeForJob(tx, { orgId: ctx.orgId, jobId: job.id, itemId: itemId!, rollId: i.rollId, quantity: i.quantity, waste: i.waste, userId: ctx.userId, reason: i.reason }));
      kickJobs();
      revalidateJob(job.id);
      revalidatePath("/admin/inventory");
      return { message: `Recorded ${i.quantity}${i.waste ? ` + ${i.waste} waste` : ""}.`, data: { txnId: used.id } };
    },
  );
}

export async function startTimerAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ jobId: zf.uuid() }), form, async ({ jobId }) => {
    const ctx = await staffAction("jobs.update");
    const db = await getDb();
    const job = await scopedJob(db, ctx, jobId);
    await db.transaction(async (tx) => startTimer(tx, ctx, job.id));
    revalidateJob(job.id);
    return { message: "Timer started." };
  });
}

export async function stopTimerAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ jobId: zf.uuid() }), form, async ({ jobId }) => {
    const ctx = await staffAction("jobs.update");
    const db = await getDb();
    const job = await scopedJob(db, ctx, jobId);
    const t = await db.transaction(async (tx) => stopTimer(tx, ctx));
    revalidateJob(job.id);
    return { message: t ? `Timer stopped — ${t.minutes} min logged.` : "No timer was running." };
  });
}

export async function addManualTimeAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({ jobId: zf.uuid(), userId: z.string().uuid("Choose a team member"), date: zf.date(), start: z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM"), end: z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM"), note: zf.optStr(300) }),
    form,
    async (i) => {
      const ctx = await staffAction(["jobs.update", "jobs.approve"]);
      const db = await getDb();
      const job = await scopedJob(db, ctx, i.jobId);
      const [loc] = await db.select().from(locations).where(eq(locations.id, job.locationId)).limit(1);
      const startedAt = zonedToUtc(i.date, i.start, loc?.timezone ?? "America/Chicago");
      const endedAt = zonedToUtc(i.date, i.end, loc?.timezone ?? "America/Chicago");
      const minutes = Math.round((endedAt.getTime() - startedAt.getTime()) / 60000);
      if (minutes <= 0) throw badRequest("End time must be after the start time.", { end: "Must be after start" });
      if (minutes > 16 * 60) throw badRequest("A single entry cannot exceed 16 hours.", { end: "Too long" });
      const [u] = await db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.id, i.userId), eq(users.orgId, ctx.orgId))).limit(1);
      if (!u) throw notFound("Team member");
      await db.transaction(async (tx) => {
        const [entry] = await tx.insert(timeEntries).values({ orgId: ctx.orgId, jobId: job.id, userId: u.id, startedAt, endedAt, minutes, note: i.note ?? "Manual entry" }).returning();
        await tx.update(jobs).set({ actualLaborMin: sql`${jobs.actualLaborMin} + ${minutes}`, updatedAt: new Date() }).where(eq(jobs.id, job.id));
        await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: "time.manual_entry", entityType: "job", entityId: job.id, summary: `${minutes} min added for ${u.name} on ${job.number}`, after: { entryId: entry.id, startedAt, endedAt }, reason: i.note });
      });
      revalidateJob(job.id);
      return { message: `${minutes} minutes added for ${u.name}.` };
    },
  );
}

export async function startQcAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ jobId: zf.uuid() }), form, async ({ jobId }) => {
    const ctx = await staffAction("jobs.update");
    const db = await getDb();
    const job = await scopedJob(db, ctx, jobId);
    if (!["installation", "quality_inspection", "correction_required"].includes(job.status)) throw conflict("Quality inspection starts once installation is underway.");
    await db.transaction(async (tx) => {
      if (job.status === "correction_required") await transitionJob(tx, actor(ctx), job.id, "quality_inspection");
      await startQc(tx, actor(ctx), job.id);
    });
    kickJobs();
    revalidateJob(job.id);
    return { message: "Quality inspection started." };
  });
}

export async function completeQcAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ inspectionId: zf.uuid() }), form, async ({ inspectionId }) => {
    const ctx = await staffAction("jobs.update");
    const db = await getDb();
    const [insp] = await db.select().from(inspections).where(and(eq(inspections.id, inspectionId), eq(inspections.orgId, ctx.orgId))).limit(1);
    if (!insp) throw notFound("Inspection");
    const job = await scopedJob(db, ctx, insp.jobId);
    const results: Record<string, { result: "pass" | "fail" | "na"; note?: string | null }> = {};
    const fieldErrors: Record<string, string> = {};
    for (const [k, v] of form.entries()) {
      if (!k.startsWith("r:")) continue;
      const id = k.slice(2);
      const result = String(v);
      if (!["pass", "fail", "na"].includes(result)) continue;
      const note = String(form.get(`n:${id}`) ?? "").trim().slice(0, 500) || null;
      if (result === "fail" && !note) fieldErrors[`n:${id}`] = "Describe what needs correcting";
      results[id] = { result: result as "pass" | "fail" | "na", note };
    }
    if (Object.keys(fieldErrors).length) throw badRequest("Add a note for each failed item so the correction task is clear.", fieldErrors);
    const res = await db.transaction(async (tx) => completeQc(tx, actor(ctx), insp.id, results));
    kickJobs();
    revalidateJob(job.id);
    return { message: res.failed ? `${res.failed} item${res.failed === 1 ? "" : "s"} failed — correction tasks created and the job is marked Correction required.` : "Quality inspection passed. The job can be completed." };
  });
}

export async function overrideQcAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ inspectionId: zf.uuid(), reason: zf.req("Reason", 1000) }), form, async ({ inspectionId, reason }) => {
    const ctx = await staffAction(["jobs.update", "jobs.approve"]);
    const db = await getDb();
    const [insp] = await db.select().from(inspections).where(and(eq(inspections.id, inspectionId), eq(inspections.orgId, ctx.orgId))).limit(1);
    if (!insp) throw notFound("Inspection");
    const job = await scopedJob(db, ctx, insp.jobId);
    await db.transaction(async (tx) => {
      await overrideQc(tx, actor(ctx), insp.id, reason);
      await logActivity(tx, { orgId: ctx.orgId, type: "job.qc_override", summary: `Quality inspection overridden on ${job.number}`, body: reason, customerId: job.customerId, jobId: job.id, userId: ctx.userId });
    });
    revalidateJob(job.id);
    return { message: "QC overridden. The job can now be completed." };
  });
}

export async function addChangeOrderAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ jobId: zf.uuid(), description: zf.req("Description", 500), amount: zf.money() }), form, async ({ jobId, description, amount }) => {
    const ctx = await staffAction("jobs.update");
    if (amount === 0) throw badRequest("Enter a non-zero amount.", { amount: "Amount required" });
    const db = await getDb();
    const job = await scopedJob(db, ctx, jobId);
    if (["closed", "cancelled", "delivered"].includes(job.status)) throw conflict("This job is closed.");
    await addChangeOrder(db, ctx, job.id, { description, amountCents: amount });
    revalidateJob(job.id);
    return { message: "Change order added — awaiting customer approval." };
  });
}

export async function decideChangeOrderAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ changeOrderId: zf.uuid(), decision: z.enum(["approve", "decline"]), customerName: zf.req("Customer name", 120) }), form, async (i) => {
    const ctx = await staffAction("jobs.update");
    const db = await getDb();
    const [co] = await db.select().from(changeOrders).where(and(eq(changeOrders.id, i.changeOrderId), eq(changeOrders.orgId, ctx.orgId))).limit(1);
    if (!co) throw notFound("Change order");
    const job = await scopedJob(db, ctx, co.jobId);
    await db.transaction(async (tx) => {
      await decideChangeOrder(tx, ctx, co.id, i.decision === "approve", i.customerName);
      await logActivity(tx, { orgId: ctx.orgId, type: "job.change_order", summary: `Change order ${i.decision === "approve" ? "approved" : "declined"} by ${i.customerName}: ${co.description}`, customerId: job.customerId, jobId: job.id, userId: ctx.userId });
    });
    revalidateJob(job.id);
    return { message: i.decision === "approve" ? "Change order approved and added to the job total." : "Change order declined." };
  });
}

/** Installer self-assignment from the installer app. */
export async function claimJobAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ jobId: zf.uuid() }), form, async ({ jobId }) => {
    const ctx = await staffAction("jobs.update");
    const db = await getDb();
    const job = await scopedJob(db, ctx, jobId);
    const crew = await db.select().from(jobAssignments).where(eq(jobAssignments.jobId, job.id));
    if (crew.some((c) => c.userId === ctx.userId)) return { message: "You're already on this job." };
    await db.insert(jobAssignments).values({ jobId: job.id, userId: ctx.userId, role: crew.some((c) => c.role === "lead") ? "installer" : "lead" }).onConflictDoNothing();
    await logActivity(db, { orgId: ctx.orgId, type: "job.crew", summary: `${ctx.name} claimed ${job.number}`, customerId: job.customerId, jobId: job.id, userId: ctx.userId });
    revalidateJob(job.id);
    return { message: `You're on ${job.number}.` };
  });
}
