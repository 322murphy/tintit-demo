import type { Metadata } from "next";
import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { KanbanSquare, List, Magnet, Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { orgTimezone } from "@/lib/services/core";
import { boardLeads, listLeads, listStages, sourceAttribution, type LeadFilters } from "@/lib/services/leads";
import { Badge, Card, CardHeader, DataTable, EmptyState, FilterBar, FilterSelect, PageHeader, Pagination, StatusBadge, pageParam, strParam, withParams } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { customerName, titleCase, cn } from "@/lib/utils";
import { formatCents } from "@/lib/money";
import { formatInTz, relativeTime } from "@/lib/dates";
import { LEAD_SOURCES } from "@/lib/catalog/labels";
import { LeadBoard } from "./board";

export const metadata: Metadata = { title: "Leads" };
const PAGE_SIZE = 25;

const sourceLabel = (s: string) => LEAD_SOURCES.find((x) => x.value === s)?.label ?? titleCase(s);

export default async function LeadsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("leads.view");
  const params = await searchParams;
  const db = await getDb();
  const view = strParam(params.view) === "board" ? "board" : "list";
  const page = pageParam(params.page);
  const statusParam = strParam(params.status);
  const filters: LeadFilters = {
    q: strParam(params.q),
    stage: strParam(params.stage),
    source: strParam(params.source),
    assignee: strParam(params.assignee),
    status: statusParam === "open" || statusParam === "won" || statusParam === "lost" ? statusParam : undefined,
    overdue: strParam(params.overdue) === "1",
    locationIds: await scopedLocationIds(ctx),
  };
  const [stages, staff, attribution, TZ] = await Promise.all([
    listStages(db, ctx.orgId),
    db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.orgId, ctx.orgId), eq(users.kind, "staff"), eq(users.isActive, true))).orderBy(users.name),
    sourceAttribution(db, ctx.orgId, filters.locationIds),
    orgTimezone(db, ctx.orgId),
  ]);
  const stageBy = new Map(stages.map((s) => [s.key, s]));
  const now = Date.now();
  const canMove = can(ctx, "leads.update");
  const attrTotals = attribution.reduce((a, r) => ({ total: a.total + r.total, won: a.won + r.won, wonValue: a.wonValue + r.wonValue }), { total: 0, won: 0, wonValue: 0 });

  const filterBar = (
    <FilterBar path="/admin/leads" params={params} searchPlaceholder="Lead, customer, email, phone…">
      {view === "board" ? <input type="hidden" name="view" value="board" /> : null}
      {view === "list" ? <FilterSelect name="stage" label="Stage" value={filters.stage} options={stages.map((s) => ({ value: s.key, label: s.name }))} /> : null}
      <FilterSelect name="source" label="Source" value={filters.source} options={LEAD_SOURCES} />
      <FilterSelect name="assignee" label="Assignee" value={filters.assignee} options={[{ value: "none", label: "Unassigned" }, ...staff.map((s) => ({ value: s.id, label: s.name }))]} />
      {view === "list" ? (
        <FilterSelect
          name="status"
          label="Status"
          value={filters.status}
          options={[
            { value: "open", label: "Open" },
            { value: "won", label: "Won" },
            { value: "lost", label: "Lost" },
          ]}
        />
      ) : null}
      <FilterSelect name="overdue" label="Follow-up" value={filters.overdue ? "1" : undefined} options={[{ value: "1", label: "Overdue only" }]} />
    </FilterBar>
  );

  const toggle = (
    <div className="inline-flex rounded-lg border border-border-strong bg-surface p-0.5" role="group" aria-label="View">
      <Link href={withParams("/admin/leads", { view: null, page: null }, params)} aria-current={view === "list" ? "page" : undefined} className={cn("inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-sm", view === "list" ? "bg-surface-3 font-semibold" : "text-muted hover:text-fg")}>
        <List className="size-4" aria-hidden /> List
      </Link>
      <Link href={withParams("/admin/leads", { view: "board", page: null, stage: null, status: null }, params)} aria-current={view === "board" ? "page" : undefined} className={cn("inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-sm", view === "board" ? "bg-surface-3 font-semibold" : "text-muted hover:text-fg")}>
        <KanbanSquare className="size-4" aria-hidden /> Board
      </Link>
    </div>
  );

  const header = (
    <PageHeader
      title="Leads"
      description="Every inquiry from the website, instant quote, phone and referrals — tracked from first contact to won or lost."
      actions={
        <>
          {toggle}
          {can(ctx, "leads.create") ? (
            <LinkButton href="/admin/leads/new" size="sm">
              <Plus className="size-4" aria-hidden /> New lead
            </LinkButton>
          ) : null}
        </>
      }
    />
  );

  const attributionCard = (
    <Card className="mb-6">
      <CardHeader title="Lead sources · last 90 days" description={`${attrTotals.total} leads · ${attrTotals.won} won · ${formatCents(attrTotals.wonValue)} won value`} />
      {attribution.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted">No leads in the last 90 days.</p>
      ) : (
        <div className="grid gap-px overflow-hidden rounded-b-xl bg-border sm:grid-cols-2 lg:grid-cols-4">
          {attribution.slice(0, 8).map((r) => {
            const pct = attrTotals.total ? Math.round((r.total / attrTotals.total) * 100) : 0;
            return (
              <Link key={r.source} href={withParams("/admin/leads", { source: r.source, page: null }, params)} className="bg-surface px-4 py-3 hover:bg-surface-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-sm font-medium">{sourceLabel(r.source)}</span>
                  <span className="tabular text-sm font-semibold">{r.total}</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
                  <div className="h-full rounded-full bg-brand" style={{ width: `${Math.max(pct, 2)}%` }} />
                </div>
                <p className="tabular mt-1 text-xs text-muted">
                  {r.won} won · {formatCents(r.wonValue, { compact: r.wonValue >= 100000 })} · {r.won + r.lost ? Math.round((r.won / (r.won + r.lost)) * 100) : 0}% win rate
                </p>
              </Link>
            );
          })}
        </div>
      )}
    </Card>
  );

  if (view === "board") {
    const rows = await boardLeads(db, ctx.orgId, filters);
    return (
      <>
        {header}
        {filterBar}
        {stages.length === 0 ? (
          <EmptyState icon={Magnet} title="No pipeline stages" description="Pipeline stages are configured in Settings." />
        ) : (
          <LeadBoard
            canMove={canMove}
            stages={stages.map((s) => ({ key: s.key, name: s.name, kind: s.kind, probability: s.probability }))}
            leads={rows.map(({ lead, customer, assignee }) => ({
              id: lead.id,
              title: lead.title,
              customer: customer ? customerName(customer) : "No customer",
              valueCents: lead.valueCents,
              stageKey: lead.stageKey,
              assignee,
              followUp: lead.nextFollowUpAt ? formatInTz(lead.nextFollowUpAt, TZ, "short") : null,
              overdue: lead.status === "open" && lead.nextFollowUpAt !== null && lead.nextFollowUpAt.getTime() < now,
              source: sourceLabel(lead.source),
              age: relativeTime(lead.createdAt),
            }))}
          />
        )}
        <p className="mt-2 text-xs text-muted">Drag cards between columns, or use the stage menu on each card. Won and lost columns show the last 90 days.</p>
      </>
    );
  }

  const { total, rows } = await listLeads(db, ctx.orgId, filters, { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
  return (
    <>
      {header}
      {attributionCard}
      {filterBar}
      <DataTable
        rows={rows}
        rowKey={(r) => r.lead.id}
        rowHref={(r) => `/admin/leads/${r.lead.id}`}
        empty={<EmptyState icon={Magnet} title={Object.values(filters).some((v) => v && !Array.isArray(v)) ? "No leads match these filters" : "No leads yet"} description="Leads are captured automatically from quotes, bookings and the website, or add one manually." />}
        columns={[
          {
            key: "t",
            header: "Lead",
            cell: (r) => (
              <span className="block max-w-[260px]">
                <span className="block truncate">{r.lead.title}</span>
                <span className="block truncate text-xs font-normal text-muted">{r.customer ? customerName(r.customer) : "No customer"}</span>
              </span>
            ),
          },
          {
            key: "s",
            header: "Stage",
            cell: (r) => {
              const st = stageBy.get(r.lead.stageKey);
              return st?.kind === "open" ? <Badge tone="info">{st.name}</Badge> : <StatusBadge status={r.lead.status} label={st?.name ?? titleCase(r.lead.stageKey)} />;
            },
          },
          { key: "v", header: "Value", className: "tabular text-right", headerClassName: "text-right", cell: (r) => (r.lead.valueCents ? formatCents(r.lead.valueCents) : <span className="text-faint">—</span>) },
          { key: "p", header: "Prob.", className: "tabular text-right", headerClassName: "text-right", cell: (r) => `${r.lead.probability}%` },
          { key: "src", header: "Source", cell: (r) => <span className="text-xs">{sourceLabel(r.lead.source)}</span> },
          { key: "a", header: "Assignee", cell: (r) => <span className="text-xs">{r.assignee ?? <span className="text-faint">Unassigned</span>}</span> },
          {
            key: "f",
            header: "Next follow-up",
            cell: (r) => {
              if (!r.lead.nextFollowUpAt) return <span className="text-xs text-faint">—</span>;
              const overdue = r.lead.status === "open" && r.lead.nextFollowUpAt.getTime() < now;
              return <span className={cn("text-xs", overdue ? "rounded bg-danger-bg px-1.5 py-0.5 font-semibold text-danger" : "text-muted")}>{overdue ? "Overdue · " : ""}{formatInTz(r.lead.nextFollowUpAt, TZ, "short")}</span>;
            },
          },
          { key: "age", header: "Age", cell: (r) => <span className="text-xs text-muted">{relativeTime(r.lead.createdAt)}</span> },
        ]}
      />
      <Pagination path="/admin/leads" page={page} pageSize={PAGE_SIZE} total={total} params={params} />
    </>
  );
}
