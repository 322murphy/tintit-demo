import { and, asc, desc, eq, gte, ilike, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import { customers, leads, pipelineStages, users } from "@/lib/db/schema";
import { audit, logActivity } from "./core";
import { badRequest, notFound } from "@/lib/errors";

export type LeadFilters = {
  q?: string;
  stage?: string;
  source?: string;
  assignee?: string;
  status?: "open" | "won" | "lost";
  overdue?: boolean;
  locationIds: string[] | null;
};

export async function listStages(db: DbOrTx, orgId: string) {
  return db.select().from(pipelineStages).where(eq(pipelineStages.orgId, orgId)).orderBy(asc(pipelineStages.position));
}

const isUuid = (s?: string) => Boolean(s && /^[0-9a-f-]{36}$/i.test(s));

/** WHERE clause for lead lists/boards. Joins `customers` (left) for search. */
export function leadWhere(orgId: string, f: LeadFilters): SQL {
  const w: SQL[] = [eq(leads.orgId, orgId)];
  if (f.locationIds) w.push(or(isNull(leads.locationId), inArray(leads.locationId, f.locationIds))!);
  if (f.stage) w.push(eq(leads.stageKey, f.stage));
  if (f.source) w.push(eq(leads.source, f.source));
  if (f.status) w.push(eq(leads.status, f.status));
  if (f.assignee === "none") w.push(isNull(leads.assignedTo));
  else if (isUuid(f.assignee)) w.push(eq(leads.assignedTo, f.assignee!));
  if (f.overdue) w.push(and(eq(leads.status, "open"), lt(leads.nextFollowUpAt, new Date()))!);
  if (f.q) {
    const like = `%${f.q}%`;
    w.push(
      or(
        ilike(leads.title, like),
        ilike(leads.campaign, like),
        ilike(customers.email, like),
        ilike(customers.phone, like),
        ilike(customers.companyName, like),
        sql`(coalesce(${customers.firstName}, '') || ' ' || coalesce(${customers.lastName}, '')) ilike ${like}`,
      )!,
    );
  }
  return and(...w)!;
}

export async function listLeads(db: DbOrTx, orgId: string, f: LeadFilters, opts: { limit: number; offset: number }) {
  const where = leadWhere(orgId, f);
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(leads).leftJoin(customers, eq(customers.id, leads.customerId)).where(where);
  const rows = await db
    .select({ lead: leads, customer: customers, assignee: users.name })
    .from(leads)
    .leftJoin(customers, eq(customers.id, leads.customerId))
    .leftJoin(users, eq(users.id, leads.assignedTo))
    .where(where)
    .orderBy(sql`case when ${leads.status} = 'open' and ${leads.nextFollowUpAt} < now() then 0 else 1 end`, desc(leads.createdAt))
    .limit(opts.limit)
    .offset(opts.offset);
  return { total, rows };
}

/** Leads for the kanban board: every open lead plus won/lost from the last 90 days. */
export async function boardLeads(db: DbOrTx, orgId: string, f: LeadFilters) {
  const since = new Date(Date.now() - 90 * 86400_000);
  return db
    .select({ lead: leads, customer: customers, assignee: users.name })
    .from(leads)
    .leftJoin(customers, eq(customers.id, leads.customerId))
    .leftJoin(users, eq(users.id, leads.assignedTo))
    .where(and(leadWhere(orgId, { ...f, status: undefined, stage: undefined }), or(eq(leads.status, "open"), gte(leads.stageChangedAt, since))))
    .orderBy(desc(leads.valueCents), desc(leads.createdAt))
    .limit(600);
}

/** Counts and won value by source for the attribution widget. */
export async function sourceAttribution(db: DbOrTx, orgId: string, locationIds: string[] | null, days = 90) {
  const since = new Date(Date.now() - days * 86400_000);
  return db
    .select({
      source: leads.source,
      total: sql<number>`count(*)::int`,
      won: sql<number>`count(*) filter (where ${leads.status} = 'won')::int`,
      lost: sql<number>`count(*) filter (where ${leads.status} = 'lost')::int`,
      wonValue: sql<number>`coalesce(sum(${leads.valueCents}) filter (where ${leads.status} = 'won'), 0)::int`,
      openValue: sql<number>`coalesce(sum(${leads.valueCents}) filter (where ${leads.status} = 'open'), 0)::int`,
    })
    .from(leads)
    .where(and(eq(leads.orgId, orgId), gte(leads.createdAt, since), locationIds ? or(isNull(leads.locationId), inArray(leads.locationId, locationIds)) : undefined))
    .groupBy(leads.source)
    .orderBy(desc(sql`count(*)`));
}

/**
 * Moves a lead to a pipeline stage: probability and status follow the stage,
 * a lost reason is required for lost stages. Logged and audited.
 */
export async function moveLeadToStage(db: DbOrTx, actor: { orgId: string; userId: string }, leadId: string, stageKey: string, lostReason?: string | null) {
  const [lead] = await db.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.orgId, actor.orgId))).limit(1);
  if (!lead) throw notFound("Lead");
  const stages = await listStages(db, actor.orgId);
  const to = stages.find((s) => s.key === stageKey);
  if (!to) throw badRequest("Unknown pipeline stage.");
  const from = stages.find((s) => s.key === lead.stageKey);
  const reason = lostReason?.trim() || null;
  if (to.kind === "lost" && !reason) throw badRequest("Enter why this lead was lost.", { lostReason: "A reason is required" });
  if (lead.stageKey === to.key && (to.kind !== "lost" || reason === lead.lostReason)) return lead;
  const [updated] = await db
    .update(leads)
    .set({ stageKey: to.key, probability: to.probability, status: to.kind, stageChangedAt: new Date(), lostReason: to.kind === "lost" ? reason : null, updatedAt: new Date() })
    .where(eq(leads.id, lead.id))
    .returning();
  const summary = `Stage: ${from?.name ?? lead.stageKey} → ${to.name}`;
  await logActivity(db, { orgId: actor.orgId, type: "lead.stage_changed", summary, body: to.kind === "lost" ? `Lost reason: ${reason}` : null, customerId: lead.customerId, leadId: lead.id, userId: actor.userId, meta: { from: lead.stageKey, to: to.key } });
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "lead.move", entityType: "lead", entityId: lead.id, summary: `${lead.title}: ${summary}`, before: { stageKey: lead.stageKey, status: lead.status, probability: lead.probability }, after: { stageKey: to.key, status: to.kind, probability: to.probability }, reason });
  return updated;
}
