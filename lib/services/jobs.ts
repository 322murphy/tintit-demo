import { and, asc, eq, isNull, sql, desc } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import {
  appointments,
  changeOrders,
  employeeProfiles,
  inspectionItems,
  inspectionTemplates,
  inspections,
  jobAssignments,
  jobStatusHistory,
  jobs,
  leads,
  tasks,
  timeEntries,
  vehicles,
  type JobStatus,
} from "@/lib/db/schema";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { audit, logActivity, notify } from "./core";
import { emitEvent } from "./automation";
import { createFinalInvoiceForJob } from "./billing";
import { issueWarrantyForJob } from "./warranty";
import { releaseReservations } from "./inventory";

export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  pending: "Pending",
  awaiting_deposit: "Awaiting deposit",
  scheduled: "Scheduled",
  checked_in: "Checked in",
  inspection_complete: "Inspection complete",
  ready_for_production: "Ready for production",
  tint_removal: "Tint removal",
  preparation: "Preparation",
  installation: "Installation",
  quality_inspection: "Quality inspection",
  correction_required: "Correction required",
  completed: "Completed",
  ready_for_pickup: "Ready for pickup",
  delivered: "Delivered",
  closed: "Closed",
  cancelled: "Cancelled",
};

/** Normal forward path. Anything else requires an audited manager override. */
export const JOB_FLOW: Record<JobStatus, JobStatus[]> = {
  pending: ["awaiting_deposit", "scheduled", "checked_in", "cancelled"],
  awaiting_deposit: ["scheduled", "pending", "cancelled"],
  scheduled: ["checked_in", "pending", "cancelled"],
  checked_in: ["inspection_complete", "cancelled"],
  inspection_complete: ["ready_for_production"],
  ready_for_production: ["tint_removal", "preparation", "installation"],
  tint_removal: ["preparation", "installation"],
  preparation: ["installation"],
  installation: ["quality_inspection"],
  quality_inspection: ["completed", "correction_required"],
  correction_required: ["installation", "quality_inspection"],
  completed: ["ready_for_pickup", "delivered"],
  ready_for_pickup: ["delivered"],
  delivered: ["closed"],
  closed: [],
  cancelled: [],
};

export const PRODUCTION_COLUMNS: JobStatus[] = ["scheduled", "checked_in", "ready_for_production", "tint_removal", "preparation", "installation", "quality_inspection", "correction_required", "ready_for_pickup"];

type Actor = { orgId: string; userId: string; canOverride: boolean };

export async function getJob(db: DbOrTx, orgId: string, jobId: string) {
  const [job] = await db.select().from(jobs).where(and(eq(jobs.id, jobId), eq(jobs.orgId, orgId))).limit(1);
  if (!job) throw notFound("Job");
  return job;
}

async function gateCheck(db: DbOrTx, jobId: string, to: JobStatus) {
  if (to === "inspection_complete" || to === "ready_for_production") {
    const [ci] = await db.select().from(inspections).where(and(eq(inspections.jobId, jobId), eq(inspections.kind, "checkin"))).orderBy(desc(inspections.createdAt)).limit(1);
    if (!ci || !["passed", "overridden"].includes(ci.status) || !ci.signatureName) return "Complete the check-in inspection with the customer's authorization signature first.";
  }
  if (to === "completed") {
    const [qc] = await db.select().from(inspections).where(and(eq(inspections.jobId, jobId), eq(inspections.kind, "qc"))).orderBy(desc(inspections.createdAt)).limit(1);
    if (!qc || !["passed", "overridden"].includes(qc.status)) return "A passed quality inspection is required before completion.";
  }
  return null;
}

/**
 * Moves a job through the workflow. Skipped steps or failed gates require the
 * jobs.approve permission plus a reason, and are recorded as overrides.
 */
export async function transitionJob(db: DbOrTx, actor: Actor, jobId: string, to: JobStatus, opts: { reason?: string | null; override?: boolean } = {}) {
  const job = await getJob(db, actor.orgId, jobId);
  if (job.status === to) return job;
  const allowed = JOB_FLOW[job.status].includes(to);
  const gate = await gateCheck(db, job.id, to);
  const needsOverride = !allowed || Boolean(gate);
  if (needsOverride) {
    if (!opts.override) throw conflict(gate ?? `Moving from "${JOB_STATUS_LABELS[job.status]}" to "${JOB_STATUS_LABELS[to]}" skips required steps.`);
    if (!actor.canOverride) throw forbidden("Only managers can override required job steps.");
    if (!opts.reason?.trim()) throw badRequest("An override reason is required.");
  }
  if (to === "cancelled" && ["completed", "ready_for_pickup", "delivered", "closed"].includes(job.status)) throw conflict("Completed jobs cannot be cancelled.");

  const now = new Date();
  const patch: Partial<typeof jobs.$inferInsert> = { status: to, updatedAt: now };
  if (to === "installation" && !job.startedAt) patch.startedAt = now;
  if (to === "completed") {
    patch.completedAt = now;
    const [t] = await db.select({ m: sql<number>`coalesce(sum(${timeEntries.minutes}), 0)::int` }).from(timeEntries).where(eq(timeEntries.jobId, job.id));
    patch.actualLaborMin = t?.m ?? 0;
    const crew = await db.select({ cost: employeeProfiles.hourlyCostCents, userId: timeEntries.userId, m: sql<number>`sum(${timeEntries.minutes})::int` }).from(timeEntries).leftJoin(employeeProfiles, eq(employeeProfiles.userId, timeEntries.userId)).where(eq(timeEntries.jobId, job.id)).groupBy(timeEntries.userId, employeeProfiles.hourlyCostCents);
    patch.laborCostCents = crew.reduce((s, c) => s + Math.round(((c.m ?? 0) / 60) * (c.cost ?? 0)), 0);
  }
  if (to === "delivered") patch.deliveredAt = now;
  if (to === "closed") patch.closedAt = now;
  await db.update(jobs).set(patch).where(eq(jobs.id, job.id));
  await db.insert(jobStatusHistory).values({ jobId: job.id, fromStatus: job.status, toStatus: to, userId: actor.userId, reason: opts.reason ?? null, isOverride: needsOverride });
  if (needsOverride) await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "job.override", entityType: "job", entityId: job.id, summary: `${job.number}: ${job.status} → ${to} (override)`, reason: opts.reason });

  if (job.appointmentId) {
    const apptStatus = to === "checked_in" ? "checked_in" : ["installation", "tint_removal", "preparation", "quality_inspection"].includes(to) ? "in_progress" : ["completed", "ready_for_pickup", "delivered", "closed"].includes(to) ? "completed" : to === "cancelled" ? "cancelled" : null;
    if (apptStatus) await db.update(appointments).set({ status: apptStatus, updatedAt: now }).where(eq(appointments.id, job.appointmentId));
  }

  const base = { jobId: job.id, customerId: job.customerId, vehicleId: job.vehicleId, locationId: job.locationId };
  await emitEvent(db, { orgId: actor.orgId, type: "job.status_changed", entityType: "job", entityId: job.id, payload: { ...base, from: job.status, to }, actorId: actor.userId });
  if (to === "checked_in") await emitEvent(db, { orgId: actor.orgId, type: "customer.checked_in", entityType: "job", entityId: job.id, payload: base, actorId: actor.userId });
  if (to === "cancelled") await releaseReservations(db, job.id);
  if (to === "correction_required") await notify(db, { orgId: actor.orgId, title: `${job.number} needs correction`, link: `/admin/jobs/${job.id}`, roleKeys: ["manager"], level: "warning", locationId: job.locationId });
  if (to === "completed") {
    const invoice = job.kind === "warranty" ? null : await createFinalInvoiceForJob(db, actor, job.id);
    await issueWarrantyForJob(db, actor.orgId, job.id);
    if (job.estimateId) {
      await db.update(leads).set({ stageKey: "won", status: "won", stageChangedAt: now }).where(and(eq(leads.estimateId, job.estimateId), eq(leads.status, "open")));
      const { estimates } = await import("@/lib/db/schema");
      await db.update(estimates).set({ status: "converted", convertedAt: now }).where(eq(estimates.id, job.estimateId));
    }
    await emitEvent(db, { orgId: actor.orgId, type: "job.completed", entityType: "job", entityId: job.id, payload: { ...base, invoiceId: invoice?.id ?? null }, actorId: actor.userId });
  }
  if (to === "delivered") await emitEvent(db, { orgId: actor.orgId, type: "job.delivered", entityType: "job", entityId: job.id, payload: base, actorId: actor.userId });
  await logActivity(db, { orgId: actor.orgId, type: "job.status", summary: `${job.number}: ${JOB_STATUS_LABELS[job.status]} → ${JOB_STATUS_LABELS[to]}${needsOverride ? " (override)" : ""}`, customerId: job.customerId, jobId: job.id, userId: actor.userId });
  return { ...job, ...patch };
}

export type CheckInInput = {
  vin?: string | null;
  plate?: string | null;
  odometer?: string | null;
  existingDamage?: string | null;
  existingTint?: string | null;
  glassCondition?: string | null;
  belongings?: string | null;
  filmConfirmed: boolean;
  shadeConfirmed: boolean;
  estimatedCompletion?: string | null;
  technicianId?: string | null;
  bayId?: string | null;
  signatureName: string;
  signatureData: string;
  notes?: string | null;
};

export async function recordCheckIn(db: DbOrTx, actor: Actor, jobId: string, input: CheckInInput) {
  const job = await getJob(db, actor.orgId, jobId);
  if (!["pending", "scheduled", "checked_in", "awaiting_deposit"].includes(job.status)) throw conflict("This job has already been checked in.");
  if (job.status === "awaiting_deposit" && !actor.canOverride) throw conflict("The deposit has not been received. A manager can override.");
  if (!input.filmConfirmed || !input.shadeConfirmed) throw badRequest("Confirm the film and shade with the customer.");
  if (!input.signatureName.trim() || !input.signatureData) throw badRequest("The customer's authorization signature is required.");
  const [tpl] = await db.select().from(inspectionTemplates).where(and(eq(inspectionTemplates.orgId, actor.orgId), eq(inspectionTemplates.kind, "checkin"), eq(inspectionTemplates.appliesTo, job.kind === "architectural" ? "architectural" : "automotive"))).limit(1);
  const [insp] = await db
    .insert(inspections)
    .values({
      orgId: actor.orgId,
      jobId: job.id,
      templateId: tpl?.id ?? null,
      kind: "checkin",
      status: "passed",
      inspectorId: actor.userId,
      data: { ...input, signatureData: undefined },
      signatureName: input.signatureName,
      signatureData: input.signatureData.slice(0, 200_000),
      notes: input.notes ?? null,
      completedAt: new Date(),
    })
    .returning();
  if (job.vehicleId && (input.vin || input.plate)) {
    await db.update(vehicles).set({ ...(input.vin ? { vin: input.vin.toUpperCase() } : {}), ...(input.plate ? { plate: input.plate.toUpperCase() } : {}) }).where(eq(vehicles.id, job.vehicleId));
  }
  if (input.technicianId) await db.insert(jobAssignments).values({ jobId: job.id, userId: input.technicianId, role: "lead" }).onConflictDoNothing();
  if (input.bayId) await db.update(jobs).set({ bayId: input.bayId }).where(eq(jobs.id, job.id));
  if (job.status !== "checked_in") await transitionJob(db, { ...actor, canOverride: true }, job.id, "checked_in", { override: job.status === "awaiting_deposit", reason: job.status === "awaiting_deposit" ? "Checked in before deposit (manager)" : null });
  await transitionJob(db, actor, job.id, "inspection_complete");
  return insp;
}

export async function startQc(db: DbOrTx, actor: Actor, jobId: string) {
  const job = await getJob(db, actor.orgId, jobId);
  const [open] = await db.select().from(inspections).where(and(eq(inspections.jobId, job.id), eq(inspections.kind, "qc"), eq(inspections.status, "pending"))).limit(1);
  if (open) return open;
  const [tpl] = await db.select().from(inspectionTemplates).where(and(eq(inspectionTemplates.orgId, actor.orgId), eq(inspectionTemplates.kind, "qc"), eq(inspectionTemplates.appliesTo, job.kind === "architectural" ? "architectural" : "automotive"), eq(inspectionTemplates.isActive, true))).limit(1);
  const [insp] = await db.insert(inspections).values({ orgId: actor.orgId, jobId: job.id, templateId: tpl?.id ?? null, kind: "qc", status: "pending", inspectorId: actor.userId }).returning();
  const items = tpl?.items ?? [{ key: "complete", label: "Installation complete and clean", required: true }];
  await db.insert(inspectionItems).values(items.map((i, idx) => ({ inspectionId: insp.id, key: i.key, label: i.label, required: i.required, position: idx })));
  if (job.status === "installation") await transitionJob(db, actor, job.id, "quality_inspection");
  return insp;
}

/** Records QC results; failures create correction tasks and route the job back. */
export async function completeQc(db: DbOrTx, actor: Actor, inspectionId: string, results: Record<string, { result: "pass" | "fail" | "na"; note?: string | null }>) {
  const [insp] = await db.select().from(inspections).where(and(eq(inspections.id, inspectionId), eq(inspections.orgId, actor.orgId))).limit(1);
  if (!insp) throw notFound("Inspection");
  if (insp.status !== "pending") throw conflict("This inspection is already complete.");
  const job = await getJob(db, actor.orgId, insp.jobId);
  const items = await db.select().from(inspectionItems).where(eq(inspectionItems.inspectionId, insp.id)).orderBy(asc(inspectionItems.position));
  let failed = 0;
  for (const item of items) {
    const r = results[item.id] ?? results[item.key];
    if (!r) {
      if (item.required) throw badRequest(`Record a result for "${item.label}".`);
      continue;
    }
    if (item.required && r.result === "na") throw badRequest(`"${item.label}" is required and cannot be N/A.`);
    let correctionTaskId: string | null = null;
    if (r.result === "fail") {
      failed++;
      const [t] = await db
        .insert(tasks)
        .values({ orgId: actor.orgId, locationId: job.locationId, title: `Correct: ${item.label} (${job.number})`, description: r.note ?? null, priority: "high", department: "production", relatedType: "job", relatedId: job.id, createdBy: actor.userId, dueAt: new Date(Date.now() + 2 * 3600_000) })
        .returning();
      correctionTaskId = t.id;
    }
    await db.update(inspectionItems).set({ result: r.result, note: r.note ?? null, correctionTaskId }).where(eq(inspectionItems.id, item.id));
  }
  const status = failed ? "failed" : "passed";
  await db.update(inspections).set({ status, inspectorId: actor.userId, completedAt: new Date() }).where(eq(inspections.id, insp.id));
  if (job.status !== "quality_inspection") await transitionJob(db, { ...actor, canOverride: true }, job.id, "quality_inspection", { override: !JOB_FLOW[job.status].includes("quality_inspection"), reason: "QC recorded" });
  if (failed) await transitionJob(db, actor, job.id, "correction_required");
  return { status, failed };
}

export async function overrideQc(db: DbOrTx, actor: Actor, inspectionId: string, reason: string) {
  if (!actor.canOverride) throw forbidden("Only managers can override a quality inspection.");
  if (!reason.trim()) throw badRequest("Reason required.");
  const [insp] = await db.update(inspections).set({ status: "overridden", overrideReason: reason, completedAt: new Date() }).where(and(eq(inspections.id, inspectionId), eq(inspections.orgId, actor.orgId))).returning();
  if (!insp) throw notFound("Inspection");
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "qc.override", entityType: "inspection", entityId: insp.id, summary: "Quality inspection overridden", reason });
  return insp;
}

export async function startTimer(db: DbOrTx, actor: { orgId: string; userId: string }, jobId: string) {
  const [open] = await db.select().from(timeEntries).where(and(eq(timeEntries.userId, actor.userId), isNull(timeEntries.endedAt))).limit(1);
  if (open) {
    if (open.jobId === jobId) return open;
    await stopTimer(db, actor, open.id);
  }
  const [t] = await db.insert(timeEntries).values({ orgId: actor.orgId, jobId, userId: actor.userId, startedAt: new Date() }).returning();
  return t;
}

export async function stopTimer(db: DbOrTx, actor: { orgId: string; userId: string }, entryId?: string) {
  const [open] = entryId
    ? await db.select().from(timeEntries).where(and(eq(timeEntries.id, entryId), eq(timeEntries.orgId, actor.orgId))).limit(1)
    : await db.select().from(timeEntries).where(and(eq(timeEntries.userId, actor.userId), isNull(timeEntries.endedAt))).limit(1);
  if (!open || open.endedAt) return null;
  const end = new Date();
  const minutes = Math.max(1, Math.round((end.getTime() - open.startedAt.getTime()) / 60000));
  const [t] = await db.update(timeEntries).set({ endedAt: end, minutes }).where(eq(timeEntries.id, open.id)).returning();
  if (open.jobId) await db.update(jobs).set({ actualLaborMin: sql`${jobs.actualLaborMin} + ${minutes}` }).where(eq(jobs.id, open.jobId));
  return t;
}

export async function addChangeOrder(db: DbOrTx, actor: { orgId: string; userId: string }, jobId: string, input: { description: string; amountCents: number }) {
  const job = await getJob(db, actor.orgId, jobId);
  const [co] = await db.insert(changeOrders).values({ orgId: actor.orgId, jobId: job.id, description: input.description, amountCents: input.amountCents, requestedBy: actor.userId }).returning();
  await logActivity(db, { orgId: actor.orgId, type: "job.change_order", summary: `Change order requested: ${input.description}`, customerId: job.customerId, jobId: job.id, userId: actor.userId });
  return co;
}

export async function decideChangeOrder(db: DbOrTx, actor: { orgId: string; userId: string }, changeOrderId: string, approve: boolean, approvedByName: string) {
  const [co] = await db.select().from(changeOrders).where(and(eq(changeOrders.id, changeOrderId), eq(changeOrders.orgId, actor.orgId))).limit(1);
  if (!co) throw notFound("Change order");
  if (co.status !== "pending") throw conflict("Already decided.");
  await db.update(changeOrders).set({ status: approve ? "approved" : "declined", approvedByName, approvedAt: new Date() }).where(eq(changeOrders.id, co.id));
  if (approve) await db.update(jobs).set({ priceTotalCents: sql`${jobs.priceTotalCents} + ${co.amountCents}` }).where(eq(jobs.id, co.jobId));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: approve ? "change_order.approve" : "change_order.decline", entityType: "job", entityId: co.jobId, summary: `${co.description}: ${co.amountCents} cents`, reason: `Customer: ${approvedByName}` });
}

export async function jobStatusTimeline(db: DbOrTx, jobId: string) {
  return db.select().from(jobStatusHistory).where(eq(jobStatusHistory.jobId, jobId)).orderBy(asc(jobStatusHistory.createdAt));
}
