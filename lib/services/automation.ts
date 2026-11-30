import { and, asc, eq, inArray, lte, sql, desc, lt, gte } from "drizzle-orm";
import type { Db, DbOrTx } from "@/lib/db";
import {
  appointments,
  automationRuns,
  automations,
  backgroundJobs,
  customers,
  domainEvents,
  estimates,
  invoices,
  jobs,
  leads,
  locations,
  reviewInvitations,
  tasks,
  vehicles,
  warranties,
  type AutomationCondition,
} from "@/lib/db/schema";
import { getSettings } from "@/lib/settings";
import { issueToken } from "@/lib/auth/tokens";
import { formatCents } from "@/lib/money";
import { formatInTz, addMinutes } from "@/lib/dates";
import { customerName, vehicleLabel } from "@/lib/utils";
import { sendTemplate } from "./messaging";
import { notify, staffByRole } from "./core";

export const EVENT_TYPES = {
  "lead.created": "New lead captured",
  "quote.completed": "Instant quote completed",
  "estimate.sent": "Estimate sent",
  "estimate.viewed": "Estimate viewed",
  "estimate.accepted": "Estimate accepted",
  "estimate.declined": "Estimate declined",
  "appointment.booked": "Appointment booked",
  "appointment.confirmed": "Appointment confirmed",
  "appointment.upcoming": "Appointment reminder due",
  "appointment.cancelled": "Appointment cancelled",
  "deposit.paid": "Deposit paid (verified)",
  "payment.received": "Payment received (verified)",
  "invoice.paid": "Invoice paid in full",
  "invoice.overdue": "Invoice overdue",
  "customer.checked_in": "Customer checked in",
  "job.status_changed": "Job status changed",
  "job.completed": "Installation complete",
  "job.delivered": "Vehicle/project delivered",
  "inventory.low_stock": "Inventory below reorder point",
  "warranty.issued": "Warranty issued",
  "warranty_claim.submitted": "Warranty claim submitted",
  "feedback.received": "Customer feedback received",
} as const;

export type EventType = keyof typeof EVENT_TYPES;

export const STEP_TYPES = {
  send_message: "Send templated email/SMS to the customer",
  notify_staff: "Notify staff (in-app)",
  create_task: "Create a follow-up task",
  assign_salesperson: "Assign a salesperson (round-robin)",
  update_lead_stage: "Move the lead to a pipeline stage",
  request_review: "Send a review invitation",
} as const;

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

function getPath(obj: Record<string, unknown>, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, k) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[k] : undefined), obj);
}

export function evaluateConditions(conditions: AutomationCondition[], payload: Record<string, unknown>) {
  return conditions.every((c) => {
    const v = getPath(payload, c.field);
    switch (c.op) {
      case "exists":
        return v !== undefined && v !== null && v !== "";
      case "eq":
        return v === c.value;
      case "neq":
        return v !== c.value;
      case "gt":
        return typeof v === "number" && typeof c.value === "number" && v > c.value;
      case "lt":
        return typeof v === "number" && typeof c.value === "number" && v < c.value;
      case "in":
        return Array.isArray(c.value) && c.value.includes(v as never);
      default:
        return false;
    }
  });
}

function entityKeyFor(payload: Record<string, unknown>, entityType: string, entityId: string | null) {
  if (typeof payload.customerId === "string") return `customer:${payload.customerId}`;
  return `${entityType}:${entityId ?? "none"}`;
}

/**
 * Persists a domain event, cancels runs that this event completes, and queues
 * steps for every matching active automation. Safe inside a transaction.
 */
export async function emitEvent(
  db: DbOrTx,
  input: { orgId: string; type: EventType; entityType: string; entityId?: string | null; payload?: Record<string, unknown>; actorId?: string | null; isTest?: boolean },
) {
  const payload = input.payload ?? {};
  const [event] = await db
    .insert(domainEvents)
    .values({ orgId: input.orgId, type: input.type, entityType: input.entityType, entityId: input.entityId ?? null, payload, actorId: input.actorId ?? null })
    .returning();
  const entityKey = entityKeyFor(payload, input.entityType, input.entityId ?? null);

  // Stop-on-objective: cancel running sequences listening for this event.
  const cancellable = await db.select({ id: automations.id, cancelOn: automations.cancelOn }).from(automations).where(eq(automations.orgId, input.orgId));
  const cancelIds = cancellable.filter((a) => a.cancelOn.includes(input.type)).map((a) => a.id);
  if (cancelIds.length) {
    const runs = await db
      .select({ id: automationRuns.id })
      .from(automationRuns)
      .where(and(inArray(automationRuns.automationId, cancelIds), eq(automationRuns.entityKey, entityKey), eq(automationRuns.status, "running")));
    if (runs.length) {
      const runIds = runs.map((r) => r.id);
      await db.update(automationRuns).set({ status: "cancelled", finishedAt: new Date(), error: `Stopped by ${input.type}` }).where(inArray(automationRuns.id, runIds));
      await db.update(backgroundJobs).set({ status: "cancelled", finishedAt: new Date() }).where(and(inArray(backgroundJobs.automationRunId, runIds), eq(backgroundJobs.status, "queued")));
    }
  }

  const matches = await db
    .select()
    .from(automations)
    .where(and(eq(automations.orgId, input.orgId), eq(automations.triggerEvent, input.type), eq(automations.isActive, true)));

  for (const auto of matches) {
    if (!evaluateConditions(auto.conditions, payload)) continue;
    const inserted = await db
      .insert(automationRuns)
      .values({ orgId: input.orgId, automationId: auto.id, eventId: event.id, entityKey, stepsTotal: auto.steps.length, isTest: Boolean(input.isTest) })
      .onConflictDoNothing()
      .returning();
    const run = inserted[0];
    if (!run) continue;
    let offset = 0;
    for (const [i, step] of auto.steps.entries()) {
      offset += step.delayMinutes;
      await db
        .insert(backgroundJobs)
        .values({
          orgId: input.orgId,
          type: "automation.step",
          payload: { automationId: auto.id, step, eventPayload: payload, eventType: input.type, live: auto.isLive && !input.isTest },
          runAt: addMinutes(new Date(), offset),
          automationRunId: run.id,
          stepIndex: i,
          idempotencyKey: `${run.id}:${i}`,
        })
        .onConflictDoNothing();
    }
    await db.update(automations).set({ runCount: sql`${automations.runCount} + 1`, lastRunAt: new Date() }).where(eq(automations.id, auto.id));
  }
  return event;
}

/** Template variables resolved at send time so messages reflect current data. */
export async function buildVars(db: DbOrTx, orgId: string, p: Record<string, unknown>) {
  const s = await getSettings(db, orgId);
  const vars: Record<string, string> = {
    companyName: s.company.name,
    companyPhone: s.company.phone,
    companyEmail: s.company.email,
    reviewUrl: s.company.googleReviewUrl,
    portalUrl: `${appUrl()}/portal`,
    bookUrl: `${appUrl()}/book`,
    quoteUrl: `${appUrl()}/quote`,
    aftercare: s.policies.aftercare,
  };
  const tz = s.regional.timezone;
  if (typeof p.customerId === "string") {
    const [c] = await db.select().from(customers).where(eq(customers.id, p.customerId)).limit(1);
    if (c) {
      vars.firstName = c.firstName ?? customerName(c);
      vars.customerName = customerName(c);
    }
  }
  if (typeof p.vehicleId === "string") {
    const [v] = await db.select().from(vehicles).where(eq(vehicles.id, p.vehicleId)).limit(1);
    if (v) vars.vehicle = vehicleLabel(v);
  }
  if (typeof p.estimateId === "string") {
    const [e] = await db.select().from(estimates).where(eq(estimates.id, p.estimateId)).limit(1);
    if (e) {
      vars.estimateNumber = e.number;
      vars.estimateTotal = formatCents(e.totalCents);
      vars.estimateUrl = `${appUrl()}/e/${await issueToken(db, { orgId, scope: "estimate", entityId: e.id, customerId: e.customerId })}`;
    }
  }
  if (typeof p.appointmentId === "string") {
    const [a] = await db.select({ a: appointments, l: locations }).from(appointments).innerJoin(locations, eq(locations.id, appointments.locationId)).where(eq(appointments.id, p.appointmentId)).limit(1);
    if (a) {
      vars.appointmentTime = formatInTz(a.a.startsAt, a.l.timezone, "datetime");
      vars.locationName = a.l.name;
      vars.locationAddress = [a.l.addressLine1, a.l.city, a.l.state].filter(Boolean).join(", ");
      vars.manageUrl = `${appUrl()}/b/${await issueToken(db, { orgId, scope: "booking", entityId: a.a.id, customerId: a.a.customerId })}`;
    }
  }
  if (typeof p.invoiceId === "string") {
    const [inv] = await db.select().from(invoices).where(eq(invoices.id, p.invoiceId)).limit(1);
    if (inv) {
      vars.invoiceNumber = inv.number;
      vars.invoiceTotal = formatCents(inv.totalCents);
      vars.balanceDue = formatCents(inv.totalCents - inv.paidCents - inv.creditedCents);
      vars.payUrl = `${appUrl()}/i/${await issueToken(db, { orgId, scope: "invoice", entityId: inv.id, customerId: inv.customerId })}`;
    }
  }
  if (typeof p.warrantyId === "string") {
    const [w] = await db.select().from(warranties).where(eq(warranties.id, p.warrantyId)).limit(1);
    if (w) {
      vars.warrantyNumber = w.number;
      vars.warrantyUrl = `${appUrl()}/w/${await issueToken(db, { orgId, scope: "warranty", entityId: w.id, customerId: w.customerId })}`;
    }
  }
  if (typeof p.jobId === "string") {
    const [j] = await db.select().from(jobs).where(eq(jobs.id, p.jobId)).limit(1);
    if (j) vars.jobNumber = j.number;
  }
  void tz;
  return vars;
}

type StepPayload = { automationId: string; step: { type: string; params: Record<string, unknown> }; eventPayload: Record<string, unknown>; eventType: string; live: boolean };

async function runStep(db: DbOrTx, orgId: string, job: StepPayload): Promise<Record<string, unknown>> {
  const { step, eventPayload: p } = job;
  const params = step.params ?? {};
  switch (step.type) {
    case "send_message": {
      if (typeof p.customerId !== "string") return { skipped: "no customer" };
      const channel = (params.channel as "email" | "sms") ?? "sms";
      const vars = await buildVars(db, orgId, p);
      const msg = await sendTemplate(db, {
        orgId,
        customerId: p.customerId,
        channel,
        templateKey: String(params.template),
        vars,
        live: job.live,
        leadId: typeof p.leadId === "string" ? p.leadId : null,
        jobId: typeof p.jobId === "string" ? p.jobId : null,
      });
      if (!msg) return { skipped: `template ${String(params.template)}/${channel} missing or inactive` };
      return { messageId: msg.id, status: msg.status };
    }
    case "notify_staff": {
      const vars = await buildVars(db, orgId, p);
      const title = String(params.title ?? "Notification").replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? "");
      await notify(db, { orgId, title, body: params.body ? String(params.body) : undefined, link: params.link ? String(params.link).replace(/\{\{(\w+)\}\}/g, (_, k) => String(p[k] ?? "")) : undefined, roleKeys: (params.roles as string[]) ?? ["owner"], level: (params.level as "info") ?? "info" });
      return { notified: params.roles ?? ["owner"] };
    }
    case "create_task": {
      const due = addMinutes(new Date(), Number(params.dueInMinutes ?? 60 * 24));
      const vars = await buildVars(db, orgId, p);
      const title = String(params.title ?? "Follow up").replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? "");
      let assignee: string | null = null;
      if (typeof p.leadId === "string") {
        const [l] = await db.select({ assignedTo: leads.assignedTo }).from(leads).where(eq(leads.id, p.leadId)).limit(1);
        assignee = l?.assignedTo ?? null;
      }
      const relatedType = typeof p.estimateId === "string" ? "estimate" : typeof p.leadId === "string" ? "lead" : typeof p.jobId === "string" ? "job" : typeof p.customerId === "string" ? "customer" : null;
      const relatedId = (p.estimateId ?? p.leadId ?? p.jobId ?? p.customerId ?? null) as string | null;
      const [t] = await db.insert(tasks).values({ orgId, title, priority: (params.priority as "normal") ?? "normal", dueAt: due, assignedTo: assignee, relatedType, relatedId, department: (params.department as string) ?? "sales" }).returning();
      return { taskId: t.id };
    }
    case "assign_salesperson": {
      if (typeof p.leadId !== "string") return { skipped: "no lead" };
      const [lead] = await db.select().from(leads).where(eq(leads.id, p.leadId)).limit(1);
      if (!lead || lead.assignedTo) return { skipped: "already assigned" };
      const reps = await staffByRole(db, orgId, (params.roles as string[]) ?? ["sales"]);
      if (!reps.length) return { skipped: "no sales reps" };
      const counts = await db
        .select({ userId: leads.assignedTo, n: sql<number>`count(*)::int` })
        .from(leads)
        .where(and(eq(leads.orgId, orgId), eq(leads.status, "open")))
        .groupBy(leads.assignedTo);
      const load = (id: string) => counts.find((c) => c.userId === id)?.n ?? 0;
      const rep = [...reps].sort((a, b) => load(a.id) - load(b.id))[0];
      await db.update(leads).set({ assignedTo: rep.id, updatedAt: new Date() }).where(eq(leads.id, lead.id));
      if (lead.customerId) await db.update(customers).set({ assignedTo: rep.id }).where(and(eq(customers.id, lead.customerId), sql`${customers.assignedTo} is null`));
      await notify(db, { orgId, userId: rep.id, title: `New lead assigned: ${lead.title}`, link: `/admin/leads/${lead.id}` });
      return { assignedTo: rep.id };
    }
    case "update_lead_stage": {
      if (typeof p.leadId !== "string") return { skipped: "no lead" };
      await db.update(leads).set({ stageKey: String(params.stage), stageChangedAt: new Date(), updatedAt: new Date() }).where(eq(leads.id, p.leadId));
      return { stage: params.stage };
    }
    case "request_review": {
      if (typeof p.customerId !== "string") return { skipped: "no customer" };
      const s = await getSettings(db, orgId);
      const channel = (params.channel as "sms" | "email") ?? s.reviews.inviteChannel;
      const vars = await buildVars(db, orgId, p);
      const msg = await sendTemplate(db, { orgId, customerId: p.customerId, channel, templateKey: "review_request", vars, live: job.live, jobId: typeof p.jobId === "string" ? p.jobId : null });
      const status = !msg ? "not_configured" : msg.status === "blocked_consent" ? "skipped_consent" : msg.status === "test_mode" ? "test_mode" : msg.status === "sent" ? "sent" : "not_configured";
      await db.insert(reviewInvitations).values({ orgId, customerId: p.customerId, jobId: typeof p.jobId === "string" ? p.jobId : null, channel, status, reviewUrl: s.company.googleReviewUrl || null, sentAt: status === "sent" ? new Date() : null });
      return { status };
    }
    default:
      throw new Error(`Unknown step type ${step.type}`);
  }
}

/**
 * Processes due background jobs. Called by /api/cron/tick, after mutations
 * (via next/server `after`) and by the dev interval in instrumentation.ts.
 */
export async function processDueJobs(db: Db, limit = 25) {
  const now = new Date();
  // Recover jobs stuck in "running" (process crash) after 10 minutes.
  await db
    .update(backgroundJobs)
    .set({ status: "queued", lockedAt: null })
    .where(and(eq(backgroundJobs.status, "running"), lt(backgroundJobs.lockedAt, addMinutes(now, -10))));

  const due = await db
    .select()
    .from(backgroundJobs)
    .where(and(eq(backgroundJobs.status, "queued"), lte(backgroundJobs.runAt, now)))
    .orderBy(asc(backgroundJobs.runAt))
    .limit(limit);

  let processed = 0;
  for (const j of due) {
    const claimed = await db
      .update(backgroundJobs)
      .set({ status: "running", lockedAt: new Date(), attempts: sql`${backgroundJobs.attempts} + 1` })
      .where(and(eq(backgroundJobs.id, j.id), eq(backgroundJobs.status, "queued")))
      .returning();
    if (!claimed.length) continue;
    processed++;
    try {
      let result: Record<string, unknown> = {};
      if (j.type === "automation.step") result = await runStep(db, j.orgId!, j.payload as unknown as StepPayload);
      await db.update(backgroundJobs).set({ status: "succeeded", result, finishedAt: new Date(), lastError: null }).where(eq(backgroundJobs.id, j.id));
      if (j.automationRunId) {
        const [run] = await db
          .update(automationRuns)
          .set({ stepsDone: sql`${automationRuns.stepsDone} + 1` })
          .where(eq(automationRuns.id, j.automationRunId))
          .returning();
        if (run && run.stepsDone >= run.stepsTotal && run.status === "running") {
          await db.update(automationRuns).set({ status: "completed", finishedAt: new Date() }).where(eq(automationRuns.id, run.id));
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const attempts = (claimed[0]?.attempts ?? 1);
      const giveUp = attempts >= j.maxAttempts;
      await db
        .update(backgroundJobs)
        .set({ status: giveUp ? "failed" : "queued", lastError: message, lockedAt: null, runAt: addMinutes(new Date(), 2 ** attempts), finishedAt: giveUp ? new Date() : null })
        .where(eq(backgroundJobs.id, j.id));
      if (giveUp && j.automationRunId) {
        await db.update(automationRuns).set({ status: "failed", error: message, finishedAt: new Date() }).where(eq(automationRuns.id, j.automationRunId));
        if (j.orgId) await notify(db, { orgId: j.orgId, title: "Automation step failed", body: message, link: "/admin/automations", level: "warning", roleKeys: ["owner", "admin"] });
      }
    }
  }
  return { processed };
}

/** Time-based sweeps: reminders, hold expiry, overdue invoices, estimate expiry. */
export async function runSweeps(db: Db) {
  const now = new Date();
  const out = { expiredHolds: 0, reminders: 0, overdue: 0, expiredEstimates: 0 };

  const expired = await db
    .update(appointments)
    .set({ status: "expired", updatedAt: now })
    .where(and(inArray(appointments.status, ["hold", "pending_deposit"]), lt(appointments.holdExpiresAt, now)))
    .returning({ id: appointments.id });
  out.expiredHolds = expired.length;

  const upcoming = await db
    .select()
    .from(appointments)
    .where(and(eq(appointments.status, "confirmed"), gte(appointments.startsAt, now), lte(appointments.startsAt, addMinutes(now, 60 * 72))));
  const orgSettings = new Map<string, Awaited<ReturnType<typeof getSettings>>>();
  for (const a of upcoming) {
    let s = orgSettings.get(a.orgId);
    if (!s) {
      s = await getSettings(db, a.orgId);
      orgSettings.set(a.orgId, s);
    }
    const hoursUntil = (a.startsAt.getTime() - now.getTime()) / 3600_000;
    for (const h of s.notifications.reminderHoursBefore) {
      if (hoursUntil > h) continue;
      const already = await db
        .select({ id: domainEvents.id })
        .from(domainEvents)
        .where(and(eq(domainEvents.type, "appointment.upcoming"), eq(domainEvents.entityId, a.id), sql`${domainEvents.payload}->>'hours' = ${String(h)}`))
        .limit(1);
      if (already.length) continue;
      await emitEvent(db, { orgId: a.orgId, type: "appointment.upcoming", entityType: "appointment", entityId: a.id, payload: { appointmentId: a.id, customerId: a.customerId, vehicleId: a.vehicleId, hours: String(h) } });
      await db.update(appointments).set({ reminderSentAt: now }).where(eq(appointments.id, a.id));
      out.reminders++;
    }
  }

  const overdue = await db
    .update(invoices)
    .set({ status: "overdue", updatedAt: now })
    .where(and(inArray(invoices.status, ["sent", "unpaid", "partially_paid"]), lt(invoices.dueAt, now)))
    .returning();
  for (const inv of overdue) {
    await emitEvent(db, { orgId: inv.orgId, type: "invoice.overdue", entityType: "invoice", entityId: inv.id, payload: { invoiceId: inv.id, customerId: inv.customerId } });
    out.overdue++;
  }

  const exp = await db
    .update(estimates)
    .set({ status: "expired", updatedAt: now })
    .where(and(inArray(estimates.status, ["sent", "viewed"]), lt(estimates.validUntil, now)))
    .returning({ id: estimates.id });
  out.expiredEstimates = exp.length;
  return out;
}

export async function recentRuns(db: DbOrTx, orgId: string, limit = 50) {
  return db
    .select({ run: automationRuns, automation: automations, event: domainEvents })
    .from(automationRuns)
    .innerJoin(automations, eq(automations.id, automationRuns.automationId))
    .innerJoin(domainEvents, eq(domainEvents.id, automationRuns.eventId))
    .where(eq(automationRuns.orgId, orgId))
    .orderBy(desc(automationRuns.createdAt))
    .limit(limit);
}
