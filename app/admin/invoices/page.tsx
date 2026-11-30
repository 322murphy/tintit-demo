import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { customers, invoices, jobs } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { orgTimezone } from "@/lib/services/core";
import { DataTable, FilterBar, FilterSelect, PageHeader, Pagination, StatusBadge, EmptyState, Tabs, Card, CardHeader, pageParam, strParam, withParams } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { formatCents } from "@/lib/money";
import { formatInTz, relativeTime } from "@/lib/dates";
import { customerName, titleCase } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { CreateFinalButton } from "./panels";

export const metadata: Metadata = { title: "Invoices" };
const PAGE_SIZE = 25;

const OPEN = sql`${invoices.status} in ('unpaid','sent','partially_paid','overdue')`;
const BAL = sql`(${invoices.totalCents} - ${invoices.paidCents} - ${invoices.creditedCents})`;
const PAST_DUE = sql`(${OPEN} and ${BAL} > 0 and ${invoices.dueAt} < now())`;

const TAB_COND: Record<string, SQL | undefined> = {
  all: undefined,
  draft: sql`${invoices.status} = 'draft'`,
  unpaid: sql`(${invoices.status} in ('unpaid','sent') and not (${invoices.dueAt} is not null and ${invoices.dueAt} < now()))`,
  partially_paid: sql`${invoices.status} = 'partially_paid'`,
  overdue: PAST_DUE,
  paid: sql`${invoices.status} = 'paid'`,
  void: sql`${invoices.status} in ('void','refunded')`,
};

const AGING = [
  { key: "current", label: "Current", cond: sql`(${invoices.dueAt} is null or ${invoices.dueAt} >= now())` },
  { key: "1-30", label: "1–30 days", cond: sql`(now() - ${invoices.dueAt}) > interval '0' and (now() - ${invoices.dueAt}) <= interval '30 days'` },
  { key: "31-60", label: "31–60 days", cond: sql`(now() - ${invoices.dueAt}) > interval '30 days' and (now() - ${invoices.dueAt}) <= interval '60 days'` },
  { key: "61-90", label: "61–90 days", cond: sql`(now() - ${invoices.dueAt}) > interval '60 days' and (now() - ${invoices.dueAt}) <= interval '90 days'` },
  { key: "90+", label: "90+ days", cond: sql`(now() - ${invoices.dueAt}) > interval '90 days'` },
];

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("invoices.view");
  const params = await searchParams;
  const db = await getDb();
  const page = pageParam(params.page);
  const q = strParam(params.q);
  const status = strParam(params.status) ?? "all";
  const kind = strParam(params.kind);
  const aging = strParam(params.aging);
  const locs = await scopedLocationIds(ctx);
  const TZ = await orgTimezone(db, ctx.orgId);

  const base: SQL[] = [eq(invoices.orgId, ctx.orgId)];
  if (locs) base.push(locs.length ? or(inArray(invoices.locationId, locs), isNull(invoices.locationId))! : sql`false`);
  if (q) {
    const like = `%${q}%`;
    base.push(or(ilike(invoices.number, like), ilike(invoices.poNumber, like), ilike(customers.firstName, like), ilike(customers.lastName, like), ilike(customers.companyName, like), ilike(customers.email, like), sql`(${customers.firstName} || ' ' || ${customers.lastName}) ilike ${like}`)!);
  }
  if (kind) base.push(eq(invoices.kind, kind as never));

  const counts = await db
    .select(Object.fromEntries(Object.entries(TAB_COND).map(([k, c]) => [k, c ? sql<number>`count(*) filter (where ${c})::int` : sql<number>`count(*)::int`])) as Record<string, SQL<number>>)
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .where(and(...base));
  const tabCounts = (counts[0] ?? {}) as unknown as Record<string, number>;

  const agingRows = await db
    .select(Object.fromEntries(AGING.flatMap((a) => [[`n_${a.key}`, sql<number>`count(*) filter (where ${a.cond})::int`], [`v_${a.key}`, sql<number>`coalesce(sum(${BAL}) filter (where ${a.cond}), 0)::float8`]])) as Record<string, SQL<number>>)
    .from(invoices)
    .where(and(eq(invoices.orgId, ctx.orgId), OPEN, sql`${BAL} > 0`, locs ? (locs.length ? or(inArray(invoices.locationId, locs), isNull(invoices.locationId)) : sql`false`) : undefined));
  const ag = (agingRows[0] ?? {}) as unknown as Record<string, number>;
  const agingTotal = AGING.reduce((s, a) => s + Number(ag[`v_${a.key}`] ?? 0), 0);

  const where = [...base];
  if (TAB_COND[status]) where.push(TAB_COND[status]!);
  const agingDef = AGING.find((a) => a.key === aging);
  if (agingDef) where.push(OPEN, sql`${BAL} > 0`, agingDef.cond);
  const cond = and(...where);
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(invoices).innerJoin(customers, eq(customers.id, invoices.customerId)).where(cond);
  const rows = await db
    .select({ inv: invoices, c: { firstName: customers.firstName, lastName: customers.lastName, companyName: customers.companyName }, job: jobs.number })
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .leftJoin(jobs, eq(jobs.id, invoices.jobId))
    .where(cond)
    .orderBy(desc(invoices.createdAt))
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE);

  const uninvoiced = can(ctx, "invoices.create")
    ? await db
        .select({ id: jobs.id, number: jobs.number, title: jobs.title, completedAt: jobs.completedAt, priceTotalCents: jobs.priceTotalCents, firstName: customers.firstName, lastName: customers.lastName, companyName: customers.companyName })
        .from(jobs)
        .innerJoin(customers, eq(customers.id, jobs.customerId))
        .where(
          and(
            eq(jobs.orgId, ctx.orgId),
            inArray(jobs.status, ["completed", "ready_for_pickup", "delivered", "closed"]),
            isNull(jobs.fleetAccountId),
            sql`${jobs.kind} <> 'warranty'`,
            locs ? (locs.length ? inArray(jobs.locationId, locs) : sql`false`) : undefined,
            sql`not exists (select 1 from invoices i where i.job_id = ${jobs.id} and i.kind = 'final' and i.status <> 'void')`,
          ),
        )
        .orderBy(desc(jobs.completedAt))
        .limit(25)
    : [];

  const tabs = [
    { key: "all", label: "All" },
    { key: "unpaid", label: "Unpaid" },
    { key: "partially_paid", label: "Partially paid" },
    { key: "overdue", label: "Overdue" },
    { key: "paid", label: "Paid" },
    { key: "draft", label: "Drafts" },
    { key: "void", label: "Void / refunded" },
  ].map((t) => ({ ...t, count: Number(tabCounts[t.key] ?? 0), href: withParams("/admin/invoices", { status: t.key === "all" ? undefined : t.key, page: undefined, aging: undefined }, params) }));

  return (
    <>
      <PageHeader
        title="Invoices"
        description="Bill customers, record payments, issue credits and track receivables."
        actions={
          <>
            {uninvoiced.length ? (
              <Dialog trigger={<>Completed jobs to invoice ({uninvoiced.length})</>} title="Completed jobs without a final invoice" description="Creates the final invoice from the accepted estimate, applies paid deposits as credits and charges approved change orders." size="lg">
                <ul className="divide-y divide-border">
                  {uninvoiced.map((j) => (
                    <li key={j.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">
                          {j.number} · {customerName(j)}
                        </p>
                        <p className="truncate text-xs text-muted">
                          {j.title} · completed {relativeTime(j.completedAt)} · {formatCents(j.priceTotalCents)}
                        </p>
                      </div>
                      <CreateFinalButton jobId={j.id} />
                    </li>
                  ))}
                </ul>
              </Dialog>
            ) : null}
            {can(ctx, "invoices.create") ? (
              <LinkButton href="/admin/invoices/new" size="sm">
                <Plus className="size-4" aria-hidden /> New invoice
              </LinkButton>
            ) : null}
          </>
        }
      />

      <Card className="mb-6">
        <CardHeader title="Accounts receivable aging" description={`${formatCents(agingTotal)} outstanding · days past due date · click a bucket to filter`} />
        <div className="grid grid-cols-2 divide-border sm:grid-cols-5 sm:divide-x">
          {AGING.map((a) => {
            const v = Number(ag[`v_${a.key}`] ?? 0);
            const n = Number(ag[`n_${a.key}`] ?? 0);
            const active = aging === a.key;
            return (
              <Link
                key={a.key}
                href={withParams("/admin/invoices", { aging: active ? undefined : a.key, status: undefined, page: undefined }, params)}
                className={cn("block px-4 py-3 transition-colors hover:bg-surface-2 sm:px-5", active && "bg-brand/10")}
                aria-current={active ? "true" : undefined}
              >
                <p className="text-xs font-medium uppercase tracking-wide text-muted">{a.label}</p>
                <p className={cn("tabular mt-1 text-lg font-semibold", a.key !== "current" && v > 0 ? (a.key === "1-30" ? "text-warning" : "text-danger") : "text-fg")}>{formatCents(v)}</p>
                <p className="text-xs text-faint">
                  {n} invoice{n === 1 ? "" : "s"}
                </p>
              </Link>
            );
          })}
        </div>
      </Card>

      <Tabs tabs={tabs} active={agingDef ? "" : status} />
      <FilterBar path="/admin/invoices" params={params} searchPlaceholder="Invoice #, PO, customer…">
        {status !== "all" ? <input type="hidden" name="status" value={status} /> : null}
        <FilterSelect
          name="kind"
          label="Kind"
          value={kind}
          options={["standard", "deposit", "final", "consolidated", "progress"].map((k) => ({ value: k, label: titleCase(k) }))}
        />
      </FilterBar>
      {agingDef ? (
        <p className="mb-3 text-sm text-muted">
          Showing open invoices aged <strong className="text-fg">{agingDef.label}</strong>.{" "}
          <Link href="/admin/invoices" className="underline">
            Clear
          </Link>
        </p>
      ) : null}
      <DataTable
        rows={rows}
        rowKey={(r) => r.inv.id}
        rowHref={(r) => `/admin/invoices/${r.inv.id}`}
        empty={<EmptyState title={q ? "No invoices match your search" : "No invoices here"} description="Invoices are created automatically for deposits and completed jobs, or create one manually." />}
        columns={[
          { key: "n", header: "Invoice", cell: (r) => <span className="font-mono text-sm">{r.inv.number}</span> },
          { key: "c", header: "Customer", cell: (r) => customerName(r.c) },
          { key: "k", header: "Kind", cell: (r) => <span className="text-xs text-muted">{titleCase(r.inv.kind)}{r.job ? ` · ${r.job}` : ""}</span> },
          {
            key: "s",
            header: "Status",
            cell: (r) => {
              const pastDue = ["unpaid", "sent", "partially_paid"].includes(r.inv.status) && r.inv.dueAt && r.inv.dueAt < new Date() && r.inv.totalCents - r.inv.paidCents - r.inv.creditedCents > 0;
              return <StatusBadge status={pastDue ? "overdue" : r.inv.status} label={pastDue && r.inv.status === "partially_paid" ? "Partial · overdue" : undefined} />;
            },
          },
          { key: "i", header: "Issued", cell: (r) => <span className="text-xs text-muted">{r.inv.issuedAt ? formatInTz(r.inv.issuedAt, TZ, "date") : "Draft"}</span> },
          { key: "d", header: "Due", cell: (r) => <span className="text-xs text-muted">{r.inv.dueAt ? formatInTz(r.inv.dueAt, TZ, "date") : "—"}</span> },
          { key: "t", header: "Total", className: "tabular text-right", headerClassName: "text-right", cell: (r) => formatCents(r.inv.totalCents) },
          {
            key: "b",
            header: "Balance",
            className: "tabular text-right",
            headerClassName: "text-right",
            cell: (r) => {
              const bal = ["void", "draft", "refunded"].includes(r.inv.status) ? 0 : Math.max(0, r.inv.totalCents - r.inv.paidCents - r.inv.creditedCents);
              return bal > 0 ? <span className="font-medium text-fg">{formatCents(bal)}</span> : <span className="text-faint">—</span>;
            },
          },
        ]}
      />
      <Pagination path="/admin/invoices" page={page} pageSize={PAGE_SIZE} total={total} params={params} />
    </>
  );
}
