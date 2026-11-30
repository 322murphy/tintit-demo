import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import { conversations, customers, jobs, leads, messages, tasks, users } from "@/lib/db/schema";
import { audit, logActivity } from "./core";
import { badRequest, notFound } from "@/lib/errors";
import { customerName } from "@/lib/utils";

export type InboxFilter = "open" | "closed" | "mine" | "unassigned" | "all";

type Scope = { orgId: string; userId: string; locationIds: string[] | null };

function scopeWhere(s: Scope): SQL[] {
  const w: SQL[] = [eq(conversations.orgId, s.orgId)];
  if (s.locationIds) w.push(or(isNull(conversations.locationId), inArray(conversations.locationId, s.locationIds))!);
  return w;
}

function filterWhere(filter: InboxFilter, userId: string): SQL | undefined {
  switch (filter) {
    case "open":
      return eq(conversations.status, "open");
    case "closed":
      return eq(conversations.status, "closed");
    case "mine":
      return and(eq(conversations.status, "open"), eq(conversations.assignedTo, userId));
    case "unassigned":
      return and(eq(conversations.status, "open"), isNull(conversations.assignedTo));
    default:
      return undefined;
  }
}

const lastMsg = (col: string) => sql.raw(`(select m.${col} from messages m where m.conversation_id = "conversations"."id" order by m.created_at desc limit 1)`);

export async function listConversations(db: DbOrTx, s: Scope, opts: { filter: InboxFilter; q?: string; limit?: number }) {
  const w = scopeWhere(s);
  const f = filterWhere(opts.filter, s.userId);
  if (f) w.push(f);
  if (opts.q) {
    const like = `%${opts.q}%`;
    w.push(
      or(
        ilike(conversations.subject, like),
        ilike(customers.email, like),
        ilike(customers.phone, like),
        ilike(customers.companyName, like),
        sql`(coalesce(${customers.firstName}, '') || ' ' || coalesce(${customers.lastName}, '')) ilike ${like}`,
        sql`exists (select 1 from ${messages} where ${messages.conversationId} = ${conversations.id} and ${messages.body} ilike ${like})`,
      )!,
    );
  }
  return db
    .select({
      c: conversations,
      customer: customers,
      assignee: users.name,
      lastBody: sql<string | null>`${lastMsg("body")}`,
      lastChannel: sql<string | null>`${lastMsg("channel")}`,
      lastDirection: sql<string | null>`${lastMsg("direction")}`,
      lastStatus: sql<string | null>`${lastMsg("status")}`,
    })
    .from(conversations)
    .leftJoin(customers, eq(customers.id, conversations.customerId))
    .leftJoin(users, eq(users.id, conversations.assignedTo))
    .where(and(...w))
    .orderBy(desc(conversations.lastMessageAt))
    .limit(opts.limit ?? 80);
}

export async function inboxCounts(db: DbOrTx, s: Scope) {
  const [row] = await db
    .select({
      open: sql<number>`count(*) filter (where ${conversations.status} = 'open')::int`,
      closed: sql<number>`count(*) filter (where ${conversations.status} = 'closed')::int`,
      mine: sql<number>`count(*) filter (where ${conversations.status} = 'open' and ${conversations.assignedTo} = ${s.userId})::int`,
      unassigned: sql<number>`count(*) filter (where ${conversations.status} = 'open' and ${conversations.assignedTo} is null)::int`,
      all: sql<number>`count(*)::int`,
      unread: sql<number>`coalesce(sum(${conversations.unreadCount}) filter (where ${conversations.status} = 'open'), 0)::int`,
    })
    .from(conversations)
    .where(and(...scopeWhere(s)));
  return row ?? { open: 0, closed: 0, mine: 0, unassigned: 0, all: 0, unread: 0 };
}

export async function loadConversation(db: DbOrTx, orgId: string, id: string) {
  const [c] = await db.select().from(conversations).where(and(eq(conversations.id, id), eq(conversations.orgId, orgId))).limit(1);
  if (!c) throw notFound("Conversation");
  return c;
}

export async function getThread(db: DbOrTx, orgId: string, id: string) {
  const conversation = await loadConversation(db, orgId, id);
  const [msgs, customerRow, leadRow, jobRow, assigneeRow] = await Promise.all([
    db.select({ m: messages, sender: users.name }).from(messages).leftJoin(users, eq(users.id, messages.sentBy)).where(eq(messages.conversationId, conversation.id)).orderBy(asc(messages.createdAt)).limit(500),
    conversation.customerId ? db.select().from(customers).where(eq(customers.id, conversation.customerId)).limit(1) : Promise.resolve([]),
    conversation.leadId ? db.select({ id: leads.id, title: leads.title, stageKey: leads.stageKey }).from(leads).where(eq(leads.id, conversation.leadId)).limit(1) : Promise.resolve([]),
    conversation.jobId ? db.select({ id: jobs.id, number: jobs.number, status: jobs.status }).from(jobs).where(eq(jobs.id, conversation.jobId)).limit(1) : Promise.resolve([]),
    conversation.assignedTo ? db.select({ name: users.name }).from(users).where(eq(users.id, conversation.assignedTo)).limit(1) : Promise.resolve([]),
  ]);
  const customer = customerRow[0] ?? null;
  const openLead = !leadRow[0] && customer ? (await db.select({ id: leads.id, title: leads.title, stageKey: leads.stageKey }).from(leads).where(and(eq(leads.customerId, customer.id), eq(leads.status, "open"))).orderBy(desc(leads.createdAt)).limit(1))[0] ?? null : null;
  return { conversation, messages: msgs, customer, lead: leadRow[0] ?? openLead, job: jobRow[0] ?? null, assignee: assigneeRow[0]?.name ?? null };
}

export async function addInternalNote(db: DbOrTx, actor: { orgId: string; userId: string }, conversationId: string, body: string) {
  const conv = await loadConversation(db, actor.orgId, conversationId);
  const text = body.trim();
  if (!text) throw badRequest("Write a note first.", { body: "Required" });
  const [msg] = await db.insert(messages).values({ orgId: actor.orgId, conversationId: conv.id, direction: "internal", channel: "note", category: "conversational", body: text, status: "received", sentBy: actor.userId }).returning();
  await db.update(conversations).set({ lastMessageAt: new Date(), unreadCount: 0 }).where(eq(conversations.id, conv.id));
  if (conv.customerId) await logActivity(db, { orgId: actor.orgId, type: "note", summary: "Internal note in inbox", body: text, customerId: conv.customerId, leadId: conv.leadId, userId: actor.userId });
  return msg;
}

export async function assignConversation(db: DbOrTx, actor: { orgId: string; userId: string }, conversationId: string, assigneeId: string | null) {
  const conv = await loadConversation(db, actor.orgId, conversationId);
  let name = "nobody";
  if (assigneeId) {
    const [u] = await db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.id, assigneeId), eq(users.orgId, actor.orgId), eq(users.kind, "staff"), eq(users.isActive, true))).limit(1);
    if (!u) throw badRequest("Choose an active team member.");
    name = u.name;
  }
  await db.update(conversations).set({ assignedTo: assigneeId }).where(eq(conversations.id, conv.id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "conversation.assign", entityType: "conversation", entityId: conv.id, summary: `Conversation assigned to ${name}`, before: { assignedTo: conv.assignedTo }, after: { assignedTo: assigneeId } });
  return name;
}

export async function setConversationStatus(db: DbOrTx, actor: { orgId: string; userId: string }, conversationId: string, status: "open" | "closed") {
  const conv = await loadConversation(db, actor.orgId, conversationId);
  await db.update(conversations).set({ status, ...(status === "closed" ? { unreadCount: 0 } : {}) }).where(eq(conversations.id, conv.id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: `conversation.${status === "closed" ? "close" : "reopen"}`, entityType: "conversation", entityId: conv.id, summary: `Conversation ${status === "closed" ? "closed" : "reopened"}` });
}

/** Sets (or clears) the follow-up reminder; a dated reminder also creates a task for the assignee. */
export async function setFollowUp(db: DbOrTx, actor: { orgId: string; userId: string }, conversationId: string, at: Date | null, note?: string | null) {
  const conv = await loadConversation(db, actor.orgId, conversationId);
  await db.update(conversations).set({ followUpAt: at }).where(eq(conversations.id, conv.id));
  if (!at) return null;
  const [c] = conv.customerId ? await db.select().from(customers).where(eq(customers.id, conv.customerId)).limit(1) : [];
  const [task] = await db
    .insert(tasks)
    .values({
      orgId: actor.orgId,
      locationId: conv.locationId,
      title: `Follow up with ${c ? customerName(c) : "customer"}${note ? ` — ${note}` : ""}`.slice(0, 200),
      description: `Inbox follow-up reminder. /admin/inbox?c=${conv.id}`,
      priority: "normal",
      dueAt: at,
      assignedTo: conv.assignedTo ?? actor.userId,
      relatedType: c ? "customer" : "conversation",
      relatedId: c ? c.id : conv.id,
      createdBy: actor.userId,
      department: "sales",
    })
    .returning();
  return task;
}

export async function markConversationRead(db: DbOrTx, orgId: string, conversationId: string) {
  const conv = await loadConversation(db, orgId, conversationId);
  await db.update(conversations).set({ unreadCount: 0 }).where(eq(conversations.id, conv.id));
  await db.update(messages).set({ readAt: new Date() }).where(and(eq(messages.conversationId, conv.id), eq(messages.direction, "inbound"), isNull(messages.readAt)));
}
