import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, desc, eq, or } from "drizzle-orm";
import { FilePlus2, MessagesSquare } from "lucide-react";
import { getDb } from "@/lib/db";
import { activities, customers, estimates, leads, locations, tasks, users } from "@/lib/db/schema";
import { requireStaff, can, canAccessLocation } from "@/lib/auth/session";
import { orgTimezone } from "@/lib/services/core";
import { listStages } from "@/lib/services/leads";
import { Alert, Badge, Card, CardBody, CardHeader, DefinitionList, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { ActivityTimeline } from "@/components/crm/timeline";
import { centsToDollarsString, formatCents } from "@/lib/money";
import { formatInTz, relativeTime, zonedParts } from "@/lib/dates";
import { customerName, formatPhone, titleCase, cn } from "@/lib/utils";
import { LEAD_SOURCES } from "@/lib/catalog/labels";
import { CompleteTaskButton, LeadEditForm, LogCallDialog, LostDialog, StageSelect, TaskQuickAdd, WonButton } from "./panels";

const isUuid = (s: string) => /^[0-9a-f-]{36}$/i.test(s);
const pad = (n: number) => String(n).padStart(2, "0");
function toLocalInput(d: Date | null, tz: string) {
  if (!d) return "";
  const p = zonedParts(d, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  if (!isUuid(id)) return { title: "Lead" };
  const db = await getDb();
  const [l] = await db.select({ title: leads.title }).from(leads).where(eq(leads.id, id)).limit(1);
  return { title: l?.title ?? "Lead" };
}

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff("leads.view");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const db = await getDb();
  const [lead] = await db.select().from(leads).where(and(eq(leads.id, id), eq(leads.orgId, ctx.orgId))).limit(1);
  if (!lead || !canAccessLocation(ctx, lead.locationId)) notFound();

  const [customerRow, stages, acts, related, ests, staff, loc, TZ] = await Promise.all([
    lead.customerId ? db.select().from(customers).where(eq(customers.id, lead.customerId)).limit(1) : Promise.resolve([]),
    listStages(db, ctx.orgId),
    db.select({ a: activities, user: users.name }).from(activities).leftJoin(users, eq(users.id, activities.userId)).where(and(eq(activities.orgId, ctx.orgId), eq(activities.leadId, lead.id))).orderBy(desc(activities.createdAt)).limit(100),
    db.select({ t: tasks, assignee: users.name }).from(tasks).leftJoin(users, eq(users.id, tasks.assignedTo)).where(and(eq(tasks.orgId, ctx.orgId), eq(tasks.relatedType, "lead"), eq(tasks.relatedId, lead.id))).orderBy(asc(tasks.status), asc(tasks.dueAt)),
    db
      .select()
      .from(estimates)
      .where(and(eq(estimates.orgId, ctx.orgId), lead.estimateId ? or(eq(estimates.leadId, lead.id), eq(estimates.id, lead.estimateId)) : eq(estimates.leadId, lead.id)))
      .orderBy(desc(estimates.createdAt)),
    db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.orgId, ctx.orgId), eq(users.kind, "staff"), eq(users.isActive, true))).orderBy(users.name),
    lead.locationId ? db.select().from(locations).where(eq(locations.id, lead.locationId)).limit(1) : Promise.resolve([]),
    orgTimezone(db, ctx.orgId),
  ]);
  const customer = customerRow[0] ?? null;
  const stage = stages.find((s) => s.key === lead.stageKey);
  const canEdit = can(ctx, "leads.update");
  const assignee = staff.find((s) => s.id === lead.assignedTo)?.name ?? null;
  const overdue = lead.status === "open" && lead.nextFollowUpAt && lead.nextFollowUpAt.getTime() < Date.now();
  const openStages = stages.filter((s) => s.kind === "open" && s.key !== "nurture");
  const currentIdx = openStages.findIndex((s) => s.key === lead.stageKey);
  const utmEntries = Object.entries(lead.utm ?? {});
  const sourceLabel = LEAD_SOURCES.find((s) => s.value === lead.source)?.label ?? titleCase(lead.source);

  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {lead.title}
            {lead.status === "open" ? <Badge tone="info">{stage?.name ?? titleCase(lead.stageKey)}</Badge> : <StatusBadge status={lead.status} label={stage?.name} />}
            {lead.isSample ? <Badge tone="warning">Sample</Badge> : null}
          </span>
        }
        description={
          <span>
            {customer ? customerName(customer) : "No customer"} · {formatCents(lead.valueCents)} · {lead.probability}% · opened {relativeTime(lead.createdAt)}
          </span>
        }
        breadcrumbs={[{ label: "Leads", href: "/admin/leads" }, { label: lead.title }]}
        actions={
          <>
            {customer && can(ctx, "estimates.create") ? (
              <LinkButton href={`/admin/estimates/new?customerId=${customer.id}&leadId=${lead.id}`} size="sm">
                <FilePlus2 className="size-4" aria-hidden /> Create estimate
              </LinkButton>
            ) : null}
            {canEdit ? <LogCallDialog leadId={lead.id} /> : null}
            {customer && can(ctx, "inbox.view") ? (
              <LinkButton href={`/admin/inbox?customerId=${customer.id}`} size="sm" variant="outline">
                <MessagesSquare className="size-4" aria-hidden /> Message
              </LinkButton>
            ) : null}
            {canEdit && lead.status !== "won" ? <WonButton leadId={lead.id} /> : null}
            {canEdit && lead.status !== "lost" ? <LostDialog leadId={lead.id} /> : null}
          </>
        }
      />

      {lead.status === "lost" ? (
        <Alert tone="danger" className="mb-4" title="Lost">
          {lead.lostReason ?? "No reason recorded."} · {formatInTz(lead.stageChangedAt, TZ, "date")}
        </Alert>
      ) : null}
      {lead.status === "won" ? (
        <Alert tone="success" className="mb-4" title="Won">
          Closed {formatInTz(lead.stageChangedAt, TZ, "date")} at {formatCents(lead.valueCents)}.
        </Alert>
      ) : null}
      {overdue ? (
        <Alert tone="warning" className="mb-4">
          Follow-up was due {formatInTz(lead.nextFollowUpAt, TZ)} ({relativeTime(lead.nextFollowUpAt)}).
        </Alert>
      ) : null}

      {lead.status === "open" ? (
        <ol className="mb-6 flex gap-1 overflow-x-auto pb-1 scroll-thin" aria-label="Pipeline progress">
          {openStages.map((s, i) => (
            <li key={s.key} className={cn("min-w-[92px] flex-1 rounded-md px-2 py-1.5 text-center text-[11px] font-medium", s.key === lead.stageKey ? "bg-brand text-brand-ink" : i < currentIdx ? "bg-brand/20 text-fg" : "bg-surface-3 text-muted")} aria-current={s.key === lead.stageKey ? "step" : undefined}>
              {s.name}
            </li>
          ))}
        </ol>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader title="Details" actions={canEdit ? <StageSelect leadId={lead.id} current={lead.stageKey} stages={stages} /> : null} />
            <CardBody>
              {canEdit ? (
                <LeadEditForm
                  staff={staff}
                  v={{
                    id: lead.id,
                    title: lead.title,
                    serviceCategory: lead.serviceCategory,
                    value: centsToDollarsString(lead.valueCents),
                    probability: lead.probability,
                    expectedCloseOn: lead.expectedCloseOn,
                    nextFollowUpAt: toLocalInput(lead.nextFollowUpAt, TZ),
                    assignedTo: lead.assignedTo,
                    score: lead.score,
                    notes: lead.notes,
                    lostReason: lead.lostReason,
                    isLost: lead.status === "lost",
                  }}
                />
              ) : (
                <DefinitionList
                  items={[
                    { label: "Service", value: lead.serviceCategory ? titleCase(lead.serviceCategory) : "—" },
                    { label: "Assigned rep", value: assignee ?? "Unassigned" },
                    { label: "Value", value: formatCents(lead.valueCents) },
                    { label: "Probability", value: `${lead.probability}%` },
                    { label: "Expected close", value: lead.expectedCloseOn ?? "—" },
                    { label: "Next follow-up", value: lead.nextFollowUpAt ? formatInTz(lead.nextFollowUpAt, TZ) : "—" },
                    { label: "Score", value: lead.score },
                    { label: "Notes", value: lead.notes ?? "—" },
                  ]}
                />
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Activity" description="Calls, messages, stage changes, estimates and notes for this lead." />
            <CardBody>
              <ActivityTimeline timezone={TZ} items={acts.map(({ a, user }) => ({ id: a.id, summary: a.summary, body: a.body, createdAt: a.createdAt, user }))} empty="No activity yet — log a call to get started." />
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Customer" />
            <CardBody className="text-sm">
              {customer ? (
                <>
                  <Link href={`/admin/customers/${customer.id}`} className="font-semibold hover:underline">
                    {customerName(customer)}
                  </Link>
                  <p className="text-muted">{titleCase(customer.type)}</p>
                  {customer.email ? (
                    <a href={`mailto:${customer.email}`} className="block text-muted hover:text-fg">
                      {customer.email}
                    </a>
                  ) : null}
                  {customer.phone ? (
                    <a href={`tel:${customer.phoneNormalized ?? customer.phone}`} className="block text-muted hover:text-fg">
                      {formatPhone(customer.phone)}
                    </a>
                  ) : null}
                  {customer.smsOptedOut ? <Badge tone="danger" className="mt-2">SMS opted out</Badge> : null}
                </>
              ) : (
                <p className="text-muted">No customer linked.</p>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Estimates"
              actions={
                customer && can(ctx, "estimates.create") ? (
                  <LinkButton href={`/admin/estimates/new?customerId=${customer.id}&leadId=${lead.id}`} size="xs" variant="outline">
                    New
                  </LinkButton>
                ) : null
              }
            />
            <CardBody className="py-2">
              {ests.length === 0 ? <p className="py-2 text-sm text-muted">No estimates yet.</p> : null}
              <ul className="divide-y divide-border">
                {ests.map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <Link href={`/admin/estimates/${e.id}`} className="min-w-0 hover:underline">
                      <span className="font-mono text-xs">{e.number}</span>
                      <span className="block truncate text-xs text-muted">{e.title}</span>
                    </Link>
                    <span className="flex shrink-0 flex-col items-end gap-0.5">
                      <StatusBadge status={e.status} />
                      <span className="tabular text-xs">{formatCents(e.totalCents)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Tasks" description={`${related.filter((r) => r.t.status !== "done" && r.t.status !== "cancelled").length} open`} />
            <CardBody className="space-y-4">
              <ul className="divide-y divide-border">
                {related.length === 0 ? <li className="py-1 text-sm text-muted">No tasks.</li> : null}
                {related.map(({ t, assignee: who }) => {
                  const late = t.status !== "done" && t.dueAt && t.dueAt.getTime() < Date.now();
                  return (
                    <li key={t.id} className="flex items-start justify-between gap-2 py-2 text-sm">
                      <span className={cn("min-w-0", t.status === "done" && "text-muted line-through")}>
                        {t.title}
                        <span className={cn("block text-xs", late ? "font-medium text-danger" : "text-muted")}>
                          {t.dueAt ? `Due ${formatInTz(t.dueAt, TZ, "short")}` : "No due date"} · {who ?? "Unassigned"}
                          {t.priority !== "normal" ? ` · ${t.priority}` : ""}
                        </span>
                      </span>
                      {canEdit && t.status !== "done" && t.status !== "cancelled" ? <CompleteTaskButton taskId={t.id} leadId={lead.id} /> : null}
                    </li>
                  );
                })}
              </ul>
              {canEdit ? <TaskQuickAdd leadId={lead.id} staff={staff} defaultAssignee={lead.assignedTo} /> : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Attribution" description="Captured automatically; read-only." />
            <CardBody>
              <DefinitionList
                className="sm:grid-cols-1"
                items={[
                  { label: "Source", value: sourceLabel },
                  { label: "Campaign", value: lead.campaign ?? "—" },
                  { label: "UTM", value: utmEntries.length ? <span className="font-mono text-xs">{utmEntries.map(([k, v]) => `${k}=${v}`).join(" · ")}</span> : "—" },
                  { label: "Location", value: loc[0]?.name ?? "—" },
                  { label: "Score", value: `${lead.score} / 100` },
                  { label: "Stage changed", value: formatInTz(lead.stageChangedAt, TZ) },
                ]}
              />
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
