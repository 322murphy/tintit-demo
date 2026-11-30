import type { Metadata } from "next";
import { and, asc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { Plus, Truck } from "lucide-react";
import { getDb } from "@/lib/db";
import { fleetAccounts, invoices, jobs, vehicles } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { Badge, DataTable, EmptyState, FilterBar, FilterSelect, PageHeader, Stat, StatusBadge, strParam } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { formatCents, percentLabel } from "@/lib/money";
import { titleCase, cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Fleet accounts" };

export default async function FleetPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("fleet.view");
  const params = await searchParams;
  const db = await getDb();
  const q = strParam(params.q);
  const type = strParam(params.type);
  const status = strParam(params.status);
  const locs = await scopedLocationIds(ctx);
  const where: SQL[] = [eq(fleetAccounts.orgId, ctx.orgId)];
  if (locs) where.push(or(isNull(fleetAccounts.locationId), inArray(fleetAccounts.locationId, locs))!);
  if (type === "dealership" || type === "fleet") where.push(eq(fleetAccounts.type, type));
  if (status === "active" || status === "on_hold" || status === "closed") where.push(eq(fleetAccounts.status, status));
  if (q) where.push(or(ilike(fleetAccounts.name, `%${q}%`), ilike(fleetAccounts.billingEmail, `%${q}%`))!);

  // Single-table selects render bare column names, so correlated subqueries name the outer table explicitly.
  const acctId = sql.raw(`"fleet_accounts"."id"`);
  const rows = await db
    .select({
      a: fleetAccounts,
      balance: sql<number>`coalesce((select sum(iv.total_cents - iv.paid_cents - iv.credited_cents) from ${invoices} iv where iv.fleet_account_id = ${acctId} and iv.status in ('unpaid','sent','partially_paid','overdue')), 0)::int`,
      overdue: sql<number>`coalesce((select sum(iv.total_cents - iv.paid_cents - iv.credited_cents) from ${invoices} iv where iv.fleet_account_id = ${acctId} and (iv.status = 'overdue' or (iv.status in ('unpaid','sent','partially_paid') and iv.due_at < now()))), 0)::int`,
      vehicleCount: sql<number>`(select count(*)::int from ${vehicles} v where v.fleet_account_id = ${acctId})`,
      openJobs: sql<number>`(select count(*)::int from ${jobs} j where j.fleet_account_id = ${acctId} and j.status not in ('delivered','closed','cancelled'))`,
      unbilled: sql<number>`(select count(*)::int from ${jobs} j where j.fleet_account_id = ${acctId} and j.status in ('completed','ready_for_pickup','delivered','closed') and not exists (select 1 from invoice_items ii join invoices i on i.id = ii.invoice_id where ii.job_id = j.id and i.status <> 'void'))`,
    })
    .from(fleetAccounts)
    .where(and(...where))
    .orderBy(asc(fleetAccounts.name));

  const totals = rows.reduce((t, r) => ({ balance: t.balance + r.balance, overdue: t.overdue + r.overdue, vehicles: t.vehicles + r.vehicleCount, unbilled: t.unbilled + r.unbilled }), { balance: 0, overdue: 0, vehicles: 0, unbilled: 0 });

  return (
    <>
      <PageHeader
        title="Fleet & dealer accounts"
        description="Dealerships and commercial fleets with account pricing, net terms, consolidated invoices and a partner portal."
        actions={
          can(ctx, "fleet.create") ? (
            <LinkButton href="/admin/fleet/new" size="sm">
              <Plus className="size-4" aria-hidden /> New account
            </LinkButton>
          ) : null
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Accounts" value={rows.length} hint={`${rows.filter((r) => r.a.status === "active").length} active`} />
        <Stat label="Receivable" value={formatCents(totals.balance)} hint="Open invoices" />
        <Stat label="Past due" value={<span className={totals.overdue ? "text-danger" : undefined}>{formatCents(totals.overdue)}</span>} />
        <Stat label="Ready to bill" value={totals.unbilled} hint="Completed jobs not yet invoiced" />
      </div>
      <FilterBar path="/admin/fleet" params={params} searchPlaceholder="Account name or billing email…">
        <FilterSelect
          name="type"
          label="Type"
          value={type}
          options={[
            { value: "dealership", label: "Dealership" },
            { value: "fleet", label: "Fleet" },
          ]}
        />
        <FilterSelect
          name="status"
          label="Status"
          value={status}
          options={[
            { value: "active", label: "Active" },
            { value: "on_hold", label: "On hold" },
            { value: "closed", label: "Closed" },
          ]}
        />
      </FilterBar>
      <DataTable
        rows={rows}
        rowKey={(r) => r.a.id}
        rowHref={(r) => `/admin/fleet/${r.a.id}`}
        empty={<EmptyState icon={Truck} title={q || type || status ? "No accounts match" : "No fleet accounts yet"} description="Create an account for each dealership or fleet customer to give them account pricing and consolidated billing." />}
        columns={[
          { key: "n", header: "Account", cell: (r) => <span>{r.a.name}<span className="block text-xs font-normal text-muted">{r.a.billingEmail ?? "No billing email"}</span></span> },
          { key: "t", header: "Type", cell: (r) => <Badge tone={r.a.type === "dealership" ? "info" : "neutral"}>{titleCase(r.a.type)}</Badge> },
          { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.a.status === "on_hold" ? "pending" : r.a.status === "closed" ? "inactive" : "active"} label={titleCase(r.a.status)} /> },
          {
            key: "b",
            header: "Balance / limit",
            className: "tabular text-right",
            headerClassName: "text-right",
            cell: (r) => {
              const over = r.a.creditLimitCents > 0 && r.balance > r.a.creditLimitCents;
              return (
                <span className={cn(over && "font-semibold text-danger")}>
                  {formatCents(r.balance)}
                  <span className="block text-xs font-normal text-muted">of {r.a.creditLimitCents ? formatCents(r.a.creditLimitCents) : "no limit"}</span>
                </span>
              );
            },
          },
          { key: "terms", header: "Terms", cell: (r) => <span className="text-xs">Net {r.a.paymentTermsDays}{r.a.discountBps ? ` · ${percentLabel(r.a.discountBps)} off` : ""}{r.a.poRequired ? " · PO" : ""}</span> },
          { key: "v", header: "Vehicles", className: "tabular text-right", headerClassName: "text-right", cell: (r) => r.vehicleCount },
          { key: "j", header: "Open jobs", className: "tabular text-right", headerClassName: "text-right", cell: (r) => r.openJobs },
          { key: "u", header: "To bill", className: "tabular text-right", headerClassName: "text-right", cell: (r) => (r.unbilled ? <Badge tone="warning">{r.unbilled}</Badge> : <span className="text-faint">0</span>) },
        ]}
      />
    </>
  );
}
