import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { ArrowLeft, Globe, Mail, MessageSquare, MessagesSquare, Phone, StickyNote, UserRound } from "lucide-react";
import { getDb } from "@/lib/db";
import { customers, messageTemplates, users } from "@/lib/db/schema";
import { requireStaff, can, canAccessLocation } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { orgTimezone } from "@/lib/services/core";
import { consentAllows, ensureConversation, renderTemplate } from "@/lib/services/messaging";
import { buildVars } from "@/lib/services/automation";
import { getThread, inboxCounts, listConversations, type InboxFilter } from "@/lib/services/inbox";
import { Badge, EmptyState, PageHeader, StatusBadge, strParam, withParams } from "@/components/ui/primitives";
import { formatInTz, relativeTime, zonedParts } from "@/lib/dates";
import { customerName, formatPhone, titleCase, truncate, cn } from "@/lib/utils";
import { AssignSelect, Composer, FollowUpDialog, MarkReadButton, StatusToggle } from "./thread-panels";

export const metadata: Metadata = { title: "Inbox" };

const FILTERS: { key: InboxFilter; label: string }[] = [
  { key: "open", label: "Open" },
  { key: "mine", label: "Mine" },
  { key: "unassigned", label: "Unassigned" },
  { key: "closed", label: "Closed" },
  { key: "all", label: "All" },
];

const CHANNEL_ICON: Record<string, typeof Mail> = { email: Mail, sms: MessageSquare, web: Globe, portal: UserRound, note: StickyNote, call: Phone };

const STATUS_EXPLAIN: Record<string, string> = {
  not_configured: "Provider not configured — logged, not delivered.",
  test_mode: "Test mode — recorded only, not delivered.",
  blocked_consent: "Blocked by the customer's messaging consent.",
  failed: "Delivery failed.",
  queued: "Queued with the provider.",
};

const isUuid = (s?: string) => Boolean(s && /^[0-9a-f-]{36}$/i.test(s));
const pad = (n: number) => String(n).padStart(2, "0");

export default async function InboxPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("inbox.view");
  const params = await searchParams;
  const db = await getDb();
  const customerId = strParam(params.customerId);

  if (isUuid(customerId)) {
    const [c] = await db.select().from(customers).where(and(eq(customers.id, customerId!), eq(customers.orgId, ctx.orgId))).limit(1);
    if (c && !c.deletedAt && canAccessLocation(ctx, c.locationId)) {
      const conv = await ensureConversation(db, { orgId: ctx.orgId, customerId: c.id, locationId: c.locationId, subject: null });
      redirect(`/admin/inbox?c=${conv.id}&filter=all`);
    }
  }

  const filterParam = strParam(params.filter) as InboxFilter | undefined;
  const filter: InboxFilter = filterParam && FILTERS.some((f) => f.key === filterParam) ? filterParam : "open";
  const q = strParam(params.q);
  const selectedId = isUuid(strParam(params.c)) ? strParam(params.c)! : null;
  const scope = { orgId: ctx.orgId, userId: ctx.userId, locationIds: await scopedLocationIds(ctx) };
  const [list, counts, TZ, staff] = await Promise.all([
    listConversations(db, scope, { filter, q }),
    inboxCounts(db, scope),
    orgTimezone(db, ctx.orgId),
    db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.orgId, ctx.orgId), eq(users.kind, "staff"), eq(users.isActive, true))).orderBy(asc(users.name)),
  ]);

  let thread: Awaited<ReturnType<typeof getThread>> | null = null;
  if (selectedId) {
    try {
      thread = await getThread(db, ctx.orgId, selectedId);
      if (!canAccessLocation(ctx, thread.conversation.locationId)) thread = null;
    } catch {
      thread = null;
    }
  }

  let templates: { key: string; name: string; channel: "email" | "sms"; subject: string | null; body: string }[] = [];
  if (thread?.customer) {
    const rows = await db.select().from(messageTemplates).where(and(eq(messageTemplates.orgId, ctx.orgId), eq(messageTemplates.isActive, true))).orderBy(asc(messageTemplates.name));
    const vars = await buildVars(db, ctx.orgId, { customerId: thread.customer.id });
    templates = rows.map((t) => ({ key: t.key, name: `${t.name}${t.category === "marketing" ? " (marketing)" : ""}`, channel: t.channel, subject: t.subject ? renderTemplate(t.subject, vars) : null, body: renderTemplate(t.body, vars) }));
  }
  const keep = { filter: filter === "open" ? null : filter, q: q ?? null };
  const fu = thread?.conversation.followUpAt ?? null;
  const fuDefault = (() => {
    const d = fu ?? new Date(Date.now() + 24 * 3600_000);
    const p = zonedParts(d, TZ);
    return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(fu ? p.hour : 10)}:${pad(fu ? p.minute : 0)}`;
  })();

  return (
    <>
      <PageHeader title="Inbox" description={`${counts.unread} unread across ${counts.open} open conversations — texts, emails, web chats and internal notes in one place.`} className="mb-4" />
      <div className="grid h-[calc(100vh-11rem)] min-h-[540px] overflow-hidden rounded-xl border border-border bg-surface lg:grid-cols-[340px_1fr]">
        <aside className={cn("flex min-h-0 flex-col border-r border-border", thread && "hidden lg:flex")} aria-label="Conversations">
          <div className="space-y-2 border-b border-border p-3">
            <form action="/admin/inbox" method="get" role="search">
              {filter !== "open" ? <input type="hidden" name="filter" value={filter} /> : null}
              <label htmlFor="inbox-q" className="sr-only">
                Search conversations
              </label>
              <input id="inbox-q" name="q" type="search" defaultValue={q ?? ""} placeholder="Search name, phone, message…" className="h-9 w-full rounded-lg border border-border-strong bg-surface px-3 text-sm" />
            </form>
            <nav className="flex gap-1 overflow-x-auto scroll-thin" aria-label="Filters">
              {FILTERS.map((f) => (
                <Link
                  key={f.key}
                  href={withParams("/admin/inbox", { filter: f.key === "open" ? null : f.key, q: q ?? null })}
                  aria-current={filter === f.key ? "page" : undefined}
                  className={cn("whitespace-nowrap rounded-full px-2.5 py-1 text-xs", filter === f.key ? "bg-brand/15 font-semibold text-fg ring-1 ring-brand/40" : "text-muted hover:bg-surface-2 hover:text-fg")}
                >
                  {f.label} <span className="text-faint">{counts[f.key]}</span>
                </Link>
              ))}
            </nav>
          </div>
          <ul className="min-h-0 flex-1 divide-y divide-border overflow-y-auto scroll-thin">
            {list.length === 0 ? (
              <li className="p-4">
                <EmptyState icon={MessagesSquare} title={q ? "No matches" : "Nothing here"} description={q ? "Try another name, phone number or phrase." : filter === "mine" ? "No open conversations are assigned to you." : "New texts, emails and web messages appear here."} />
              </li>
            ) : null}
            {list.map((r) => {
              const Icon = CHANNEL_ICON[r.lastChannel ?? "sms"] ?? MessageSquare;
              const active = r.c.id === selectedId;
              return (
                <li key={r.c.id}>
                  <Link href={withParams("/admin/inbox", { ...keep, c: r.c.id })} aria-current={active ? "page" : undefined} className={cn("block px-3 py-3 hover:bg-surface-2", active && "bg-brand/10", r.c.unreadCount > 0 && "font-semibold")}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <Icon className="size-3.5 shrink-0 text-faint" aria-label={r.lastChannel ?? "message"} />
                        <span className="truncate text-sm">{r.customer ? customerName(r.customer) : (r.c.subject ?? "Unknown sender")}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {r.c.unreadCount > 0 ? <span className="rounded-full bg-brand px-1.5 text-[11px] font-bold text-brand-ink">{r.c.unreadCount}</span> : null}
                        <span className="text-[11px] font-normal text-faint">{relativeTime(r.c.lastMessageAt)}</span>
                      </span>
                    </div>
                    <p className={cn("mt-0.5 truncate text-xs", r.c.unreadCount > 0 ? "text-fg" : "font-normal text-muted")}>
                      {r.lastDirection === "outbound" ? "You: " : r.lastDirection === "internal" ? "Note: " : ""}
                      {truncate(r.lastBody ?? "No messages yet", 90)}
                    </p>
                    <p className="mt-1 flex items-center gap-1.5 text-[11px] font-normal text-faint">
                      {r.c.status === "closed" ? <span>Closed</span> : null}
                      {r.assignee ? <span>→ {r.assignee}</span> : <span>Unassigned</span>}
                      {r.lastStatus && ["not_configured", "failed", "blocked_consent"].includes(r.lastStatus) ? <span className="text-warning">· {titleCase(r.lastStatus)}</span> : null}
                    </p>
                  </Link>
                </li>
              );
            })}
          </ul>
        </aside>

        <section className={cn("flex min-h-0 flex-col", !thread && "hidden lg:flex")} aria-label="Conversation">
          {!thread ? (
            <div className="flex flex-1 items-center justify-center p-6">
              <EmptyState icon={MessagesSquare} title={selectedId ? "Conversation not found" : "Select a conversation"} description="Choose a conversation on the left, or open one from a customer profile with “Message”." />
            </div>
          ) : (
            <>
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <Link href={withParams("/admin/inbox", keep)} className="rounded p-1 text-muted hover:bg-surface-2 lg:hidden" aria-label="Back to conversations">
                    <ArrowLeft className="size-4" />
                  </Link>
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 truncate font-semibold">
                      {thread.customer ? (
                        <Link href={`/admin/customers/${thread.customer.id}`} className="hover:underline">
                          {customerName(thread.customer)}
                        </Link>
                      ) : (
                        (thread.conversation.subject ?? "Unknown sender")
                      )}
                      <StatusBadge status={thread.conversation.status} />
                      {thread.customer?.smsOptedOut ? <Badge tone="danger">SMS STOP</Badge> : null}
                    </p>
                    <p className="flex flex-wrap gap-x-3 text-xs text-muted">
                      {thread.customer?.phone ? <span>{formatPhone(thread.customer.phone)}</span> : null}
                      {thread.customer?.email ? <span>{thread.customer.email}</span> : null}
                      {thread.lead ? (
                        <Link href={`/admin/leads/${thread.lead.id}`} className="hover:text-fg hover:underline">
                          Lead: {truncate(thread.lead.title, 40)}
                        </Link>
                      ) : null}
                      {thread.job ? (
                        <Link href={`/admin/jobs/${thread.job.id}`} className="hover:text-fg hover:underline">
                          Job {thread.job.number}
                        </Link>
                      ) : null}
                    </p>
                  </div>
                </div>
                {can(ctx, "inbox.update") ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {thread.conversation.unreadCount > 0 ? <MarkReadButton conversationId={thread.conversation.id} /> : null}
                    <FollowUpDialog conversationId={thread.conversation.id} currentLabel={fu ? formatInTz(fu, TZ, "short") : null} defaultValue={fuDefault} />
                    <AssignSelect conversationId={thread.conversation.id} staff={staff} current={thread.conversation.assignedTo} />
                    <StatusToggle conversationId={thread.conversation.id} status={thread.conversation.status} />
                  </div>
                ) : (
                  <span className="text-xs text-muted">Assigned to {thread.assignee ?? "nobody"}</span>
                )}
              </header>

              <ol className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto bg-surface-2 p-4 scroll-thin" aria-label="Messages">
                {thread.messages.length === 0 ? <li className="m-auto text-sm text-muted">No messages yet — start the conversation below.</li> : null}
                {thread.messages.map(({ m, sender }) => {
                  const Icon = CHANNEL_ICON[m.channel] ?? MessageSquare;
                  const internal = m.direction === "internal";
                  const out = m.direction === "outbound";
                  const problem = STATUS_EXPLAIN[m.status];
                  return (
                    <li key={m.id} className={cn("flex", out ? "justify-end" : internal ? "justify-center" : "justify-start")}>
                      <div className={cn("max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm shadow-sm sm:max-w-[70%]", internal ? "w-full max-w-[90%] border border-dashed border-warning/50 bg-warning-bg text-fg sm:max-w-[80%]" : out ? "rounded-br-sm bg-brand/15 ring-1 ring-brand/30" : "rounded-bl-sm border border-border bg-surface")}>
                        <p className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                          <Icon className="size-3" aria-hidden />
                          <span className="font-medium">{internal ? `Internal note · ${sender ?? "Staff"}` : out ? (sender ?? "Automated") : thread!.customer ? customerName(thread!.customer) : (m.fromAddress ?? "Customer")}</span>
                          <span>· {titleCase(m.channel)}</span>
                          {m.category === "transactional" && out ? <span>· automated</span> : null}
                          {!internal ? <StatusBadge status={m.status} className="px-1.5 py-0 text-[10px]" /> : null}
                        </p>
                        {m.subject ? <p className="mb-1 font-semibold">{m.subject}</p> : null}
                        <p className="whitespace-pre-wrap break-words">{m.body}</p>
                        {problem && out ? (
                          <p className={cn("mt-1.5 text-xs", m.status === "not_configured" || m.status === "test_mode" ? "text-warning" : "text-danger")}>
                            {problem}
                            {m.error && m.status !== "not_configured" ? ` ${m.error}` : ""}
                          </p>
                        ) : null}
                        <p className="mt-1 text-right text-[10px] text-faint">{formatInTz(m.createdAt, TZ, "short")}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>

              <Composer
                conversationId={thread.conversation.id}
                hasCustomer={Boolean(thread.customer)}
                canSend={can(ctx, "inbox.create")}
                email={thread.customer?.email ?? null}
                phone={thread.customer?.phoneNormalized ?? thread.customer?.phone ?? null}
                consent={{
                  sms: thread.customer ? consentAllows(thread.customer, "sms", "conversational") : { ok: false, reason: "No customer." },
                  email: thread.customer ? consentAllows(thread.customer, "email", "conversational") : { ok: false, reason: "No customer." },
                }}
                templates={templates}
                preferred={thread.customer?.preferredContact === "email" ? "email" : "sms"}
              />
            </>
          )}
        </section>
      </div>
    </>
  );
}
