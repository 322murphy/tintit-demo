import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import { customers, estimates, invoices, jobs, leads, purchaseOrders, taskComments, tasks, users, warrantyClaims } from "@/lib/db/schema";
import { badRequest, notFound } from "@/lib/errors";
import { customerName } from "@/lib/utils";
import { audit } from "./core";

export type TaskStatus = (typeof tasks.$inferSelect)["status"];
export type TaskPriority = (typeof tasks.$inferSelect)["priority"];
export type Recurrence = (typeof tasks.$inferSelect)["recurrence"];

export const TASK_STATUSES: { value: TaskStatus; label: string }[] = [
  { value: "todo", label: "To do" },
  { value: "in_progress", label: "In progress" },
  { value: "done", label: "Done" },
  { value: "cancelled", label: "Cancelled" },
];
export const TASK_PRIORITIES: { value: TaskPriority; label: string }[] = [
  { value: "urgent", label: "Urgent" },
  { value: "high", label: "High" },
  { value: "normal", label: "Normal" },
  { value: "low", label: "Low" },
];
export const RELATED_TYPES = [
  { value: "customer", label: "Customer" },
  { value: "lead", label: "Lead" },
  { value: "estimate", label: "Estimate" },
  { value: "job", label: "Job" },
  { value: "invoice", label: "Invoice" },
  { value: "purchase_order", label: "Purchase order" },
  { value: "warranty_claim", label: "Warranty claim" },
];
export const DEPARTMENTS = ["office", "sales", "production", "inventory", "marketing", "management"];

export function relatedHref(type: string | null, id: string | null) {
  if (!type || !id) return null;
  const map: Record<string, string> = { customer: "customers", lead: "leads", estimate: "estimates", job: "jobs", invoice: "invoices", purchase_order: "purchase-orders", warranty_claim: "warranties/claims" };
  return map[type] ? `/admin/${map[type]}/${id}` : null;
}

export type TaskFilters = { orgId: string; locationIds: string[] | null; assignedTo?: string | null; status?: string; priority?: string; due?: "overdue" | "today" | "week"; q?: string; tz: string; dayEnd: Date; weekEnd: Date };

export async function listTasks(db: DbOrTx, f: TaskFilters) {
  const where: SQL[] = [eq(tasks.orgId, f.orgId), isNull(tasks.parentId)];
  if (f.locationIds) where.push(f.locationIds.length ? or(isNull(tasks.locationId), inArray(tasks.locationId, f.locationIds))! : isNull(tasks.locationId));
  if (f.assignedTo) where.push(eq(tasks.assignedTo, f.assignedTo));
  if (f.status === "open" || !f.status) where.push(inArray(tasks.status, ["todo", "in_progress"]));
  else if (f.status !== "all") where.push(eq(tasks.status, f.status as TaskStatus));
  if (f.priority) where.push(eq(tasks.priority, f.priority as TaskPriority));
  if (f.due === "overdue") where.push(sql`${tasks.dueAt} < now() and ${tasks.status} in ('todo','in_progress')`);
  if (f.due === "today") where.push(sql`${tasks.dueAt} < ${f.dayEnd.toISOString()}::timestamptz`);
  if (f.due === "week") where.push(sql`${tasks.dueAt} < ${f.weekEnd.toISOString()}::timestamptz`);
  if (f.q) where.push(or(ilike(tasks.title, `%${f.q}%`), ilike(tasks.description, `%${f.q}%`))!);
  return db
    .select({
      t: tasks,
      assignee: users.name,
      subtasks: sql<number>`(select count(*)::int from tasks s where s.parent_id = ${tasks.id})`,
      subtasksDone: sql<number>`(select count(*)::int from tasks s where s.parent_id = ${tasks.id} and s.status = 'done')`,
      comments: sql<number>`(select count(*)::int from task_comments c where c.task_id = ${tasks.id})`,
    })
    .from(tasks)
    .leftJoin(users, eq(users.id, tasks.assignedTo))
    .where(and(...where))
    .orderBy(sql`case when ${tasks.status} in ('todo','in_progress') and ${tasks.dueAt} < now() then 0 else 1 end`, sql`${tasks.dueAt} asc nulls last`, sql`case ${tasks.priority} when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end`, desc(tasks.createdAt))
    .limit(300);
}

export type NewTask = { title: string; description: string | null; priority: TaskPriority; dueAt: Date | null; assignedTo: string | null; department: string | null; relatedType: string | null; relatedId: string | null; recurrence: Recurrence; parentId: string | null; locationId: string | null };

export async function createTask(db: DbOrTx, actor: { orgId: string; userId: string }, input: NewTask) {
  if (input.assignedTo) {
    const [u] = await db.select({ id: users.id }).from(users).where(and(eq(users.id, input.assignedTo), eq(users.orgId, actor.orgId), eq(users.kind, "staff"))).limit(1);
    if (!u) throw badRequest("Choose a valid assignee.", { assignedTo: "Invalid assignee" });
  }
  let locationId = input.locationId;
  if (input.parentId) {
    const [parent] = await db.select().from(tasks).where(and(eq(tasks.id, input.parentId), eq(tasks.orgId, actor.orgId))).limit(1);
    if (!parent) throw badRequest("Parent task not found.");
    if (parent.parentId) throw badRequest("Subtasks can’t have their own subtasks.");
    locationId ??= parent.locationId;
  }
  if ((input.relatedType && !input.relatedId) || (!input.relatedType && input.relatedId)) throw badRequest("Choose both the related record type and the record.", { relatedId: "Pick a record" });
  if (input.relatedType && input.relatedId && !(await relatedExists(db, actor.orgId, input.relatedType, input.relatedId))) throw badRequest("The related record wasn’t found.", { relatedId: "Not found" });
  const [t] = await db.insert(tasks).values({ orgId: actor.orgId, ...input, locationId, createdBy: actor.userId }).returning();
  return t;
}

async function relatedExists(db: DbOrTx, orgId: string, type: string, id: string) {
  const table = { customer: customers, lead: leads, estimate: estimates, job: jobs, invoice: invoices, purchase_order: purchaseOrders, warranty_claim: warrantyClaims }[type];
  if (!table) return false;
  const [r] = await db.select({ id: table.id }).from(table).where(and(eq(table.id, id), eq(table.orgId, orgId))).limit(1);
  return Boolean(r);
}

function nextDue(from: Date, recurrence: Recurrence) {
  const d = new Date(from);
  if (recurrence === "daily") d.setUTCDate(d.getUTCDate() + 1);
  else if (recurrence === "weekly") d.setUTCDate(d.getUTCDate() + 7);
  else if (recurrence === "monthly") d.setUTCMonth(d.getUTCMonth() + 1);
  return d;
}

/** Sets status; completing a recurring task schedules its next occurrence (once). */
export async function setTaskStatus(db: DbOrTx, actor: { orgId: string; userId: string }, taskId: string, status: TaskStatus) {
  const [t] = await db.select().from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.orgId, actor.orgId))).limit(1);
  if (!t) throw notFound("Task");
  if (t.status === status) return { task: t, next: null };
  const now = new Date();
  await db.update(tasks).set({ status, completedAt: status === "done" ? now : null, updatedAt: now }).where(eq(tasks.id, t.id));
  let next: typeof tasks.$inferSelect | null = null;
  if (status === "done" && t.recurrence !== "none") {
    let due = nextDue(t.dueAt ?? now, t.recurrence);
    while (due < now) due = nextDue(due, t.recurrence);
    [next] = await db
      .insert(tasks)
      .values({ orgId: t.orgId, locationId: t.locationId, parentId: t.parentId, title: t.title, description: t.description, priority: t.priority, department: t.department, dueAt: due, assignedTo: t.assignedTo, relatedType: t.relatedType, relatedId: t.relatedId, recurrence: t.recurrence, createdBy: actor.userId })
      .returning();
    await db.update(tasks).set({ recurrence: "none" }).where(eq(tasks.id, t.id));
  }
  return { task: { ...t, status }, next };
}

export async function updateTask(db: DbOrTx, actor: { orgId: string; userId: string }, taskId: string, patch: { title: string; description: string | null; priority: TaskPriority; dueAt: Date | null; assignedTo: string | null; department: string | null; recurrence: Recurrence }) {
  const [t] = await db.select().from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.orgId, actor.orgId))).limit(1);
  if (!t) throw notFound("Task");
  if (patch.assignedTo) {
    const [u] = await db.select({ id: users.id }).from(users).where(and(eq(users.id, patch.assignedTo), eq(users.orgId, actor.orgId))).limit(1);
    if (!u) throw badRequest("Choose a valid assignee.");
  }
  await db.update(tasks).set({ ...patch, updatedAt: new Date() }).where(eq(tasks.id, t.id));
  if (t.assignedTo !== patch.assignedTo) await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "task.reassign", entityType: "task", entityId: t.id, summary: `Task “${t.title}” reassigned`, before: { assignedTo: t.assignedTo }, after: { assignedTo: patch.assignedTo } });
}

export async function addComment(db: DbOrTx, actor: { orgId: string; userId: string }, taskId: string, body: string) {
  const [t] = await db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.orgId, actor.orgId))).limit(1);
  if (!t) throw notFound("Task");
  await db.insert(taskComments).values({ taskId: t.id, userId: actor.userId, body });
  await db.update(tasks).set({ updatedAt: new Date() }).where(eq(tasks.id, t.id));
}

export async function taskDetail(db: DbOrTx, orgId: string, taskId: string) {
  const [row] = await db.select({ t: tasks, assignee: users.name }).from(tasks).leftJoin(users, eq(users.id, tasks.assignedTo)).where(and(eq(tasks.id, taskId), eq(tasks.orgId, orgId))).limit(1);
  if (!row) return null;
  const [subtasks, comments, creator, parent] = await Promise.all([
    db.select({ t: tasks, assignee: users.name }).from(tasks).leftJoin(users, eq(users.id, tasks.assignedTo)).where(eq(tasks.parentId, taskId)).orderBy(asc(tasks.createdAt)),
    db.select({ c: taskComments, by: users.name }).from(taskComments).leftJoin(users, eq(users.id, taskComments.userId)).where(eq(taskComments.taskId, taskId)).orderBy(asc(taskComments.createdAt)),
    row.t.createdBy ? db.select({ name: users.name }).from(users).where(eq(users.id, row.t.createdBy)).limit(1) : Promise.resolve([]),
    row.t.parentId ? db.select({ id: tasks.id, title: tasks.title }).from(tasks).where(eq(tasks.id, row.t.parentId)).limit(1) : Promise.resolve([]),
  ]);
  return { ...row, subtasks, comments, creator: creator[0]?.name ?? null, parent: parent[0] ?? null, related: await relatedLabel(db, orgId, row.t.relatedType, row.t.relatedId) };
}

export async function relatedLabel(db: DbOrTx, orgId: string, type: string | null, id: string | null): Promise<string | null> {
  if (!type || !id) return type ? type.replace(/_/g, " ") : null;
  if (type === "customer") {
    const [c] = await db.select().from(customers).where(and(eq(customers.id, id), eq(customers.orgId, orgId))).limit(1);
    return c ? customerName(c) : null;
  }
  if (type === "lead") return (await db.select({ v: leads.title }).from(leads).where(and(eq(leads.id, id), eq(leads.orgId, orgId))).limit(1))[0]?.v ?? null;
  if (type === "estimate") return (await db.select({ v: estimates.number }).from(estimates).where(and(eq(estimates.id, id), eq(estimates.orgId, orgId))).limit(1))[0]?.v ?? null;
  if (type === "job") return (await db.select({ v: jobs.number }).from(jobs).where(and(eq(jobs.id, id), eq(jobs.orgId, orgId))).limit(1))[0]?.v ?? null;
  if (type === "invoice") return (await db.select({ v: invoices.number }).from(invoices).where(and(eq(invoices.id, id), eq(invoices.orgId, orgId))).limit(1))[0]?.v ?? null;
  if (type === "purchase_order") return (await db.select({ v: purchaseOrders.number }).from(purchaseOrders).where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.orgId, orgId))).limit(1))[0]?.v ?? null;
  if (type === "warranty_claim") return (await db.select({ v: warrantyClaims.number }).from(warrantyClaims).where(and(eq(warrantyClaims.id, id), eq(warrantyClaims.orgId, orgId))).limit(1))[0]?.v ?? null;
  return null;
}

/** Typeahead for the related-record picker. */
export async function searchRelated(db: DbOrTx, orgId: string, type: string, q: string) {
  const like = `%${q.trim()}%`;
  if (type === "customer") {
    const list = await db.select().from(customers).where(and(eq(customers.orgId, orgId), isNull(customers.deletedAt), or(sql`(${customers.firstName} || ' ' || ${customers.lastName}) ilike ${like}`, ilike(customers.companyName, like), ilike(customers.email, like)))).limit(8);
    return list.map((c) => ({ id: c.id, label: customerName(c), detail: c.email ?? "" }));
  }
  if (type === "lead") return (await db.select({ id: leads.id, label: leads.title, detail: leads.stageKey }).from(leads).where(and(eq(leads.orgId, orgId), ilike(leads.title, like))).limit(8)).map((r) => ({ ...r, detail: r.detail ?? "" }));
  if (type === "estimate") return (await db.select({ id: estimates.id, label: estimates.number, detail: estimates.title }).from(estimates).where(and(eq(estimates.orgId, orgId), or(ilike(estimates.number, like), ilike(estimates.title, like)))).limit(8));
  if (type === "job") return (await db.select({ id: jobs.id, label: jobs.number, detail: jobs.title }).from(jobs).where(and(eq(jobs.orgId, orgId), or(ilike(jobs.number, like), ilike(jobs.title, like)))).limit(8));
  if (type === "invoice") return (await db.select({ id: invoices.id, label: invoices.number, detail: invoices.status }).from(invoices).where(and(eq(invoices.orgId, orgId), ilike(invoices.number, like))).limit(8)).map((r) => ({ ...r, detail: String(r.detail) }));
  if (type === "purchase_order") return (await db.select({ id: purchaseOrders.id, label: purchaseOrders.number, detail: purchaseOrders.status }).from(purchaseOrders).where(and(eq(purchaseOrders.orgId, orgId), ilike(purchaseOrders.number, like))).limit(8)).map((r) => ({ ...r, detail: String(r.detail) }));
  if (type === "warranty_claim") return (await db.select({ id: warrantyClaims.id, label: warrantyClaims.number, detail: warrantyClaims.issueType }).from(warrantyClaims).where(and(eq(warrantyClaims.orgId, orgId), or(ilike(warrantyClaims.number, like), ilike(warrantyClaims.issueType, like)))).limit(8));
  return [];
}
