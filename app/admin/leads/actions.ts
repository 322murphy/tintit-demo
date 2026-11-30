"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, type DbOrTx } from "@/lib/db";
import { customers, leads, tasks, users } from "@/lib/db/schema";
import { staffAction, canAccessLocation, type Ctx } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { audit, logActivity, orgTimezone } from "@/lib/services/core";
import { captureLead, findOrCreateCustomer } from "@/lib/services/customers";
import { listStages, moveLeadToStage } from "@/lib/services/leads";
import { kickJobs } from "@/lib/jobs-runner";
import { badRequest, errorMessage, forbidden, notFound } from "@/lib/errors";
import { zonedToUtc } from "@/lib/dates";
import { LEAD_SOURCES } from "@/lib/catalog/labels";

async function loadLead(db: DbOrTx, ctx: Ctx, id: string) {
  const [l] = await db.select().from(leads).where(and(eq(leads.id, id), eq(leads.orgId, ctx.orgId))).limit(1);
  if (!l) throw notFound("Lead");
  if (!canAccessLocation(ctx, l.locationId)) throw forbidden();
  return l;
}

async function assertStaff(db: DbOrTx, orgId: string, userId: string | null) {
  if (!userId) return;
  const [u] = await db.select({ id: users.id }).from(users).where(and(eq(users.id, userId), eq(users.orgId, orgId), eq(users.kind, "staff"), eq(users.isActive, true))).limit(1);
  if (!u) throw badRequest("Choose an active team member.", { assignedTo: "Unknown user" });
}

/** "YYYY-MM-DDTHH:mm" from a datetime-local input, interpreted in the business time zone. */
async function parseLocal(db: DbOrTx, orgId: string, v: string | null) {
  if (!v) return null;
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(v);
  if (!m) throw badRequest("Enter a valid date and time.");
  return zonedToUtc(m[1], m[2], await orgTimezone(db, orgId));
}

const optLocal = () =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/, "Enter a valid date and time")
    .or(z.literal(""))
    .optional()
    .transform((v) => (v ? v : null));

/** Kanban / stage select. Called directly from the board (not a form). */
export async function moveLead(leadId: string, stageKey: string, lostReason?: string | null): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await staffAction("leads.update");
    if (!/^[0-9a-f-]{36}$/i.test(leadId) || typeof stageKey !== "string" || stageKey.length > 60) throw badRequest("Invalid move.");
    const db = await getDb();
    const lead = await loadLead(db, ctx, leadId);
    await db.transaction(async (tx) => moveLeadToStage(tx, { orgId: ctx.orgId, userId: ctx.userId }, lead.id, stageKey, lostReason ? String(lostReason).slice(0, 300) : null));
    revalidatePath("/admin/leads");
    revalidatePath(`/admin/leads/${lead.id}`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}

export async function moveLeadForm(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ leadId: zf.uuid(), stageKey: zf.req("Stage", 60), lostReason: zf.optStr(300) }), form, async (i) => {
    const res = await moveLead(i.leadId, i.stageKey, i.lostReason);
    if (!res.ok) throw badRequest(res.error ?? "Could not move the lead.", i.stageKey === "lost" ? { lostReason: res.error ?? "Required" } : undefined);
    return { message: i.stageKey === "won" ? "Marked as won." : i.stageKey === "lost" ? "Marked as lost." : "Stage updated." };
  });
}

const updateSchema = z.object({
  id: zf.uuid(),
  title: zf.req("Title", 200),
  serviceCategory: zf.optStr(40),
  value: zf.money(),
  probability: zf.int(0, 100),
  expectedCloseOn: zf.optDate(),
  nextFollowUpAt: optLocal(),
  assignedTo: zf.optUuid(),
  score: zf.int(0, 100),
  notes: zf.optStr(4000),
  lostReason: zf.optStr(300),
});

export async function updateLead(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(updateSchema, form, async (input) => {
    const ctx = await staffAction("leads.update");
    const db = await getDb();
    const before = await loadLead(db, ctx, input.id);
    await assertStaff(db, ctx.orgId, input.assignedTo);
    if (input.value < 0) throw badRequest("Value can't be negative.", { value: "Must be 0 or more" });
    if (before.status === "lost" && !input.lostReason) throw badRequest("Lost leads need a reason.", { lostReason: "Required" });
    const values = {
      title: input.title,
      serviceCategory: input.serviceCategory,
      valueCents: input.value,
      probability: input.probability,
      expectedCloseOn: input.expectedCloseOn,
      nextFollowUpAt: await parseLocal(db, ctx.orgId, input.nextFollowUpAt),
      assignedTo: input.assignedTo,
      score: input.score,
      notes: input.notes,
      lostReason: before.status === "lost" ? input.lostReason : before.lostReason,
      updatedAt: new Date(),
    };
    await db.transaction(async (tx) => {
      await tx.update(leads).set(values).where(eq(leads.id, before.id));
      const changed = (Object.keys(values) as (keyof typeof values)[]).filter((k) => k !== "updatedAt" && String(values[k] ?? "") !== String((before as Record<string, unknown>)[k] ?? ""));
      if (changed.length) {
        await logActivity(tx, { orgId: ctx.orgId, type: "lead.updated", summary: `Lead updated (${changed.join(", ")})`, customerId: before.customerId, leadId: before.id, userId: ctx.userId });
        await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: "lead.update", entityType: "lead", entityId: before.id, summary: `Lead updated: ${input.title}`, before, after: values });
      }
      if (input.assignedTo && input.assignedTo !== before.assignedTo && before.customerId) {
        await tx.update(customers).set({ assignedTo: input.assignedTo }).where(and(eq(customers.id, before.customerId), eq(customers.orgId, ctx.orgId)));
      }
    });
    revalidatePath(`/admin/leads/${before.id}`);
    revalidatePath("/admin/leads");
    return { message: "Lead saved." };
  });
}

const callSchema = z.object({
  leadId: zf.uuid(),
  outcome: z.enum(["no_answer", "left_voicemail", "connected", "email_sent", "note"]),
  body: zf.optStr(2000),
  advance: zf.bool(),
  nextFollowUpAt: optLocal(),
});

const OUTCOME_LABEL: Record<string, string> = { no_answer: "Call attempt — no answer", left_voicemail: "Call attempt — left voicemail", connected: "Call — spoke with customer", email_sent: "Email sent", note: "Note" };

export async function logLeadCall(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(callSchema, form, async (input) => {
    const ctx = await staffAction("leads.update");
    const db = await getDb();
    const lead = await loadLead(db, ctx, input.leadId);
    const stages = await listStages(db, ctx.orgId);
    const pos = (k: string) => stages.find((s) => s.key === k)?.position ?? -1;
    const target = input.outcome === "connected" ? "contacted" : input.outcome === "no_answer" || input.outcome === "left_voicemail" ? "contact_attempted" : null;
    const nextAt = await parseLocal(db, ctx.orgId, input.nextFollowUpAt);
    let moved = false;
    await db.transaction(async (tx) => {
      await logActivity(tx, { orgId: ctx.orgId, type: input.outcome === "note" ? "note" : "lead.contact", summary: OUTCOME_LABEL[input.outcome], body: input.body, customerId: lead.customerId, leadId: lead.id, userId: ctx.userId, meta: { outcome: input.outcome } });
      if (input.advance && target && lead.status === "open" && pos(lead.stageKey) < pos(target)) {
        await moveLeadToStage(tx, { orgId: ctx.orgId, userId: ctx.userId }, lead.id, target);
        moved = true;
      }
      if (nextAt) await tx.update(leads).set({ nextFollowUpAt: nextAt, updatedAt: new Date() }).where(eq(leads.id, lead.id));
    });
    revalidatePath(`/admin/leads/${lead.id}`);
    revalidatePath("/admin/leads");
    return { message: `${OUTCOME_LABEL[input.outcome]} logged${moved ? ` and moved to ${stages.find((s) => s.key === target)?.name}` : ""}.` };
  });
}

const taskSchema = z.object({
  leadId: zf.uuid(),
  title: zf.req("Task", 200),
  dueAt: optLocal(),
  assignedTo: zf.optUuid(),
  priority: z.enum(["low", "normal", "high", "urgent"]),
});

export async function addLeadTask(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(taskSchema, form, async (input) => {
    const ctx = await staffAction("leads.update");
    const db = await getDb();
    const lead = await loadLead(db, ctx, input.leadId);
    await assertStaff(db, ctx.orgId, input.assignedTo);
    await db.insert(tasks).values({ orgId: ctx.orgId, locationId: lead.locationId, title: input.title, priority: input.priority, dueAt: await parseLocal(db, ctx.orgId, input.dueAt), assignedTo: input.assignedTo ?? lead.assignedTo ?? ctx.userId, relatedType: "lead", relatedId: lead.id, createdBy: ctx.userId, department: "sales" });
    await logActivity(db, { orgId: ctx.orgId, type: "task.created", summary: `Task added: ${input.title}`, customerId: lead.customerId, leadId: lead.id, userId: ctx.userId });
    revalidatePath(`/admin/leads/${lead.id}`);
    return { message: "Task added." };
  });
}

export async function completeLeadTask(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ taskId: zf.uuid(), leadId: zf.uuid() }), form, async ({ taskId, leadId }) => {
    const ctx = await staffAction("leads.update");
    const db = await getDb();
    const lead = await loadLead(db, ctx, leadId);
    const res = await db
      .update(tasks)
      .set({ status: "done", completedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(tasks.id, taskId), eq(tasks.orgId, ctx.orgId), eq(tasks.relatedType, "lead"), eq(tasks.relatedId, lead.id)))
      .returning();
    if (!res.length) throw notFound("Task");
    await logActivity(db, { orgId: ctx.orgId, type: "task.completed", summary: `Task completed: ${res[0].title}`, customerId: lead.customerId, leadId: lead.id, userId: ctx.userId });
    revalidatePath(`/admin/leads/${lead.id}`);
    return { message: "Task completed." };
  });
}

const SOURCE_VALUES = LEAD_SOURCES.map((s) => s.value) as [string, ...string[]];

const createSchema = z.object({
  mode: z.enum(["existing", "new"]),
  customerId: zf.optUuid(),
  firstName: zf.optStr(80),
  lastName: zf.optStr(80),
  companyName: zf.optStr(120),
  email: zf.email(),
  phone: zf.optStr(30),
  customerType: z.enum(["individual", "residential", "commercial", "dealership", "fleet", "property_manager", "contractor", "referral_partner"]).default("individual"),
  title: zf.req("Lead title", 200),
  serviceCategory: z.enum(["automotive", "residential", "commercial", "fleet", "other"]),
  source: z.enum(SOURCE_VALUES),
  campaign: zf.optStr(120),
  value: zf.money(),
  locationId: zf.optUuid(),
  assignedTo: zf.optUuid(),
  nextFollowUpAt: optLocal(),
  notes: zf.optStr(4000),
});

export async function createLead(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(createSchema, form, async (input) => {
    const ctx = await staffAction("leads.create");
    if (!canAccessLocation(ctx, input.locationId)) throw forbidden();
    const db = await getDb();
    await assertStaff(db, ctx.orgId, input.assignedTo);
    const nextAt = await parseLocal(db, ctx.orgId, input.nextFollowUpAt);
    const result = await db.transaction(async (tx) => {
      let customerId: string;
      if (input.mode === "existing") {
        if (!input.customerId) throw badRequest("Choose a customer.", { customerId: "Choose a customer" });
        const [c] = await tx.select().from(customers).where(and(eq(customers.id, input.customerId), eq(customers.orgId, ctx.orgId))).limit(1);
        if (!c || c.deletedAt) throw notFound("Customer");
        if (!canAccessLocation(ctx, c.locationId)) throw forbidden();
        customerId = c.id;
      } else {
        if (!input.firstName && !input.lastName && !input.companyName) throw badRequest("Enter a name or company.", { firstName: "Name or company required" });
        if (!input.email && !input.phone) throw badRequest("Enter an email or phone so you can follow up.", { email: "Email or phone required", phone: "Email or phone required" });
        const { customer } = await findOrCreateCustomer(tx, ctx.orgId, { firstName: input.firstName, lastName: input.lastName, companyName: input.companyName, email: input.email, phone: input.phone, type: input.customerType, locationId: input.locationId, leadSource: input.source }, { source: input.source, userId: ctx.userId });
        customerId = customer.id;
      }
      const { lead, created } = await captureLead(tx, ctx.orgId, { customerId, title: input.title, serviceCategory: input.serviceCategory, source: input.source, valueCents: input.value, locationId: input.locationId, notes: input.notes, utm: input.campaign ? { utm_campaign: input.campaign } : undefined }, { userId: ctx.userId });
      const patch: Partial<typeof leads.$inferInsert> = {};
      if (input.assignedTo) patch.assignedTo = input.assignedTo;
      if (nextAt) patch.nextFollowUpAt = nextAt;
      if (input.campaign && created) patch.campaign = input.campaign;
      if (Object.keys(patch).length) await tx.update(leads).set({ ...patch, updatedAt: new Date() }).where(eq(leads.id, lead.id));
      await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: created ? "lead.create" : "lead.merge_inquiry", entityType: "lead", entityId: lead.id, summary: created ? `Lead created: ${input.title}` : `Inquiry added to existing open lead: ${lead.title}` });
      return { lead, created };
    });
    kickJobs();
    revalidatePath("/admin/leads");
    return { message: result.created ? "Lead created." : "This customer already had an open lead from the last 30 days — the inquiry was added to it.", data: { id: result.lead.id } };
  });
}
