import type { Metadata } from "next";
import Link from "next/link";
import { asc, eq, sql } from "drizzle-orm";
import { Download, Paperclip, Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { expenseCategories } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { getLocations, orgTimezone } from "@/lib/services/core";
import { resolvePeriod, PERIOD_PRESETS } from "@/lib/services/dashboard";
import { addDaysToKey } from "@/lib/dates";
import { Card, CardBody, CardHeader, DataTable, PageHeader, Pagination, Tabs, Stat, EmptyState, Badge, pageParam, strParam, withParams } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { PeriodFilter } from "@/components/dashboard/period-filter";
import { HBarList } from "@/components/dashboard/hbar-list";
import { formatCents } from "@/lib/money";
import { titleCase } from "@/lib/utils";
import { listExpenses, expenseTotalsByCategory } from "./query";
import { CategoryForm, ToggleCategory } from "./expense-form";

export const metadata: Metadata = { title: "Expenses" };
const PAGE_SIZE = 30;

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("financials.view");
  const params = await searchParams;
  const db = await getDb();
  const tab = strParam(params.tab) ?? "expenses";
  const TZ = await orgTimezone(db, ctx.orgId);
  const locs = await scopedLocationIds(ctx);
  const locations = await getLocations(db, ctx.orgId, { ids: locs });

  const tabs = [
    { key: "expenses", label: "Expenses", href: "/admin/expenses" },
    { key: "categories", label: "Categories", href: "/admin/expenses?tab=categories" },
    ...(can(ctx, "financials.export") ? [{ key: "accounting", label: "Accounting export", href: "/admin/expenses/accounting" }] : []),
  ];

  if (tab === "categories") {
    const cats = await db
      .select({ c: expenseCategories, n: sql<number>`(select count(*)::int from expenses x where x.category_id = ${expenseCategories.id})` })
      .from(expenseCategories)
      .where(eq(expenseCategories.orgId, ctx.orgId))
      .orderBy(asc(expenseCategories.name));
    const canEdit = can(ctx, "financials.update");
    return (
      <>
        <PageHeader title="Expenses" description="Operating costs for profitability and accounting exports." />
        <Tabs tabs={tabs} active={tab} />
        <Card className="max-w-3xl">
          <CardHeader title="Expense categories" description="Map these to your chart of accounts. A category whose name contains “Marketing” feeds customer acquisition cost." />
          <CardBody className="space-y-4">
            {canEdit ? <CategoryForm /> : null}
            <ul className="divide-y divide-border">
              {cats.map(({ c, n }) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    {canEdit ? <CategoryForm id={c.id} name={c.name} /> : <span className="font-medium">{c.name}</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted">{n} expense{n === 1 ? "" : "s"}</span>
                    {!c.isActive ? <Badge>Inactive</Badge> : null}
                    {canEdit ? <ToggleCategory id={c.id} active={c.isActive} /> : null}
                  </div>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      </>
    );
  }

  const page = pageParam(params.page);
  const period = resolvePeriod(strParam(params.range) ?? "ytd", strParam(params.from), strParam(params.to), TZ);
  const categoryId = strParam(params.category);
  const locationId = strParam(params.loc);
  const f = { orgId: ctx.orgId, locationIds: locs, fromKey: period.fromKey, toKeyExclusive: addDaysToKey(period.toKey, 1), categoryId: categoryId && /^[0-9a-f-]{36}$/i.test(categoryId) ? categoryId : undefined, locationId: locationId === "none" || (locationId && locations.some((l) => l.id === locationId)) ? locationId : undefined, q: strParam(params.q) };
  const [byCat, list, cats] = await Promise.all([
    expenseTotalsByCategory(db, f),
    listExpenses(db, f, { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
    db.select().from(expenseCategories).where(eq(expenseCategories.orgId, ctx.orgId)).orderBy(asc(expenseCategories.name)),
  ]);
  const total = byCat.reduce((s, c) => s + Number(c.total), 0);
  const count = byCat.reduce((s, c) => s + Number(c.n), 0);
  const recurring = list.filter((r) => r.x.recurrence !== "none").length;

  return (
    <>
      <PageHeader
        title="Expenses"
        description="Operating costs for profitability and accounting exports."
        actions={
          <>
            {can(ctx, "financials.export") ? (
              <a className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 text-sm font-medium hover:bg-surface-2" href={withParams("/admin/expenses/export", { page: undefined }, params)}>
                <Download className="size-4" aria-hidden /> Export CSV
              </a>
            ) : null}
            {can(ctx, "financials.create") ? (
              <LinkButton href="/admin/expenses/new" size="sm">
                <Plus className="size-4" aria-hidden /> Record expense
              </LinkButton>
            ) : null}
          </>
        }
      />
      <Tabs tabs={tabs} active={tab} />
      <PeriodFilter
        path="/admin/expenses"
        presets={PERIOD_PRESETS}
        preset={period.preset}
        from={period.fromKey}
        to={period.toKey}
        extra={[
          { name: "category", label: "Category", value: f.categoryId, options: cats.map((c) => ({ value: c.id, label: c.name })) },
          { name: "loc", label: "Location", value: f.locationId, options: [...locations.map((l) => ({ value: l.id, label: l.name })), { value: "none", label: "Company-wide (unallocated)" }] },
        ]}
      />
      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <div className="grid grid-cols-2 gap-3 lg:col-span-1 lg:grid-cols-1">
          <Stat label="Total expenses" value={formatCents(total)} hint={`${count} entries · ${period.label}`} />
          <Stat label="Average per entry" value={count ? formatCents(Math.round(total / count)) : "—"} hint={recurring ? `${recurring} recurring on this page` : undefined} />
        </div>
        <Card className="lg:col-span-2">
          <CardHeader title="By category" />
          <CardBody>
            <HBarList items={byCat.map((c) => ({ key: c.id, label: c.name, value: Number(c.total), display: formatCents(Number(c.total)), secondary: total ? `${((Number(c.total) / total) * 100).toFixed(0)}%` : undefined, href: withParams("/admin/expenses", { category: c.id, page: undefined }, params) }))} empty="No expenses in this period." />
          </CardBody>
        </Card>
      </div>
      <DataTable
        rows={list}
        rowKey={(r) => r.x.id}
        rowHref={can(ctx, "financials.update") ? (r) => `/admin/expenses/${r.x.id}` : undefined}
        empty={<EmptyState title="No expenses match" description="Record rent, materials, marketing and other costs to see true profitability." action={can(ctx, "financials.create") ? <LinkButton href="/admin/expenses/new" size="sm">Record expense</LinkButton> : undefined} />}
        columns={[
          { key: "d", header: "Date", cell: (r) => <span className="tabular text-sm">{r.x.incurredOn}</span> },
          { key: "v", header: "Vendor · description", cell: (r) => <span><span className="font-medium">{r.x.vendor ?? "—"}</span> <span className="text-muted">· {r.x.description}</span></span> },
          { key: "c", header: "Category", cell: (r) => <Badge>{r.category}</Badge> },
          { key: "l", header: "Location", cell: (r) => <span className="text-xs text-muted">{r.location ?? "Company-wide"}</span> },
          { key: "m", header: "Method", cell: (r) => <span className="text-xs text-muted">{r.x.paymentMethod ?? "—"}{r.x.recurrence !== "none" ? ` · ${titleCase(r.x.recurrence)}` : ""}</span> },
          {
            key: "r",
            header: "Receipt",
            cell: (r) =>
              r.x.receiptFileId ? (
                <a href={`/api/files/${r.x.receiptFileId}`} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-xs text-info hover:underline">
                  <Paperclip className="size-3" aria-hidden /> View
                </a>
              ) : (
                <span className="text-xs text-faint">—</span>
              ),
          },
          { key: "j", header: "Job", cell: (r) => (r.jobNumber ? <Link href={`/admin/jobs/${r.x.jobId}`} className="font-mono text-xs hover:underline">{r.jobNumber}</Link> : <span className="text-xs text-faint">—</span>) },
          { key: "a", header: "Amount", className: "tabular text-right", headerClassName: "text-right", cell: (r) => formatCents(r.x.amountCents) },
        ]}
      />
      <Pagination path="/admin/expenses" page={page} pageSize={PAGE_SIZE} total={count} params={params} />
    </>
  );
}
