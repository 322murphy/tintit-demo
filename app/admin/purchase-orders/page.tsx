import type { Metadata } from "next";
import { and, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { locations, purchaseOrderItems, purchaseOrders, suppliers } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { orgTimezone } from "@/lib/services/core";
import { PO_STATUS_LABELS } from "@/lib/services/purchasing";
import { DataTable, EmptyState, FilterBar, PageHeader, Pagination, StatusBadge, Tabs, pageParam, strParam, withParams } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { PO_STATUS_TABS } from "@/components/ops/styles";
import { formatCents } from "@/lib/money";
import { formatInTz } from "@/lib/dates";

export const metadata: Metadata = { title: "Purchase orders" };
const PAGE_SIZE = 25;

export default async function PurchaseOrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("purchasing.view");
  const params = await searchParams;
  const db = await getDb();
  const page = pageParam(params.page);
  const q = strParam(params.q);
  const tab = PO_STATUS_TABS.find((t) => t.key === strParam(params.status)) ?? PO_STATUS_TABS[0];
  const scoped = await scopedLocationIds(ctx);
  const tz = await orgTimezone(db, ctx.orgId);
  const canFin = can(ctx, "financials.view");

  const base: SQL[] = [eq(purchaseOrders.orgId, ctx.orgId)];
  if (scoped) base.push(inArray(purchaseOrders.locationId, scoped.length ? scoped : ["00000000-0000-0000-0000-000000000000"]));
  if (q) base.push(or(ilike(purchaseOrders.number, `%${q}%`), ilike(suppliers.name, `%${q}%`), ilike(purchaseOrders.supplierInvoiceRef, `%${q}%`))!);
  const where = tab.statuses.length ? [...base, inArray(purchaseOrders.status, tab.statuses as never[])] : base;

  const [counts, [{ total }], rows] = await Promise.all([
    db.select({ status: purchaseOrders.status, n: sql<number>`count(*)::int` }).from(purchaseOrders).innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId)).where(and(...base)).groupBy(purchaseOrders.status),
    db.select({ total: sql<number>`count(*)::int` }).from(purchaseOrders).innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId)).where(and(...where)),
    db
      .select({
        po: purchaseOrders,
        supplier: suppliers.name,
        loc: locations.name,
        lines: sql<number>`(select count(*) from ${purchaseOrderItems} where ${purchaseOrderItems.purchaseOrderId} = ${purchaseOrders.id})::int`,
      })
      .from(purchaseOrders)
      .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
      .innerJoin(locations, eq(locations.id, purchaseOrders.locationId))
      .where(and(...where))
      .orderBy(desc(purchaseOrders.createdAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
  ]);
  const countFor = (statuses: string[]) => counts.filter((c) => !statuses.length || statuses.includes(c.status)).reduce((s, c) => s + c.n, 0);

  return (
    <>
      <PageHeader
        title="Purchase orders"
        description="Order film and supplies, route for approval, send to suppliers and receive stock — film receipts create tracked rolls automatically."
        actions={
          can(ctx, "purchasing.create") ? (
            <LinkButton href="/admin/purchase-orders/new" size="sm">
              <Plus className="size-4" aria-hidden /> New purchase order
            </LinkButton>
          ) : null
        }
      />
      <Tabs tabs={PO_STATUS_TABS.map((t) => ({ key: t.key, label: t.label, count: countFor(t.statuses), href: withParams("/admin/purchase-orders", { status: t.key, page: undefined }, params) }))} active={tab.key} />
      <FilterBar path="/admin/purchase-orders" params={params} searchPlaceholder="PO #, supplier or invoice ref…">
        {tab.key !== "open" ? <input type="hidden" name="status" value={tab.key} /> : null}
      </FilterBar>
      <DataTable
        rows={rows}
        rowKey={(r) => r.po.id}
        rowHref={(r) => `/admin/purchase-orders/${r.po.id}`}
        empty={<EmptyState title={q ? "No purchase orders match" : "No purchase orders here"} description="Create one when stock runs low — low-stock alerts link straight to reordering." />}
        columns={[
          { key: "n", header: "PO", cell: (r) => r.po.number },
          { key: "s", header: "Supplier", cell: (r) => r.supplier },
          { key: "st", header: "Status", cell: (r) => <StatusBadge status={r.po.status} label={PO_STATUS_LABELS[r.po.status]} /> },
          { key: "l", header: "Ship to", cell: (r) => <span className="text-xs text-muted">{r.loc}</span> },
          { key: "e", header: "Expected", cell: (r) => <span className="text-xs">{r.po.expectedOn ?? "—"}</span> },
          { key: "li", header: "Lines", className: "tabular", cell: (r) => r.lines },
          ...(canFin ? [{ key: "t", header: "Subtotal", className: "tabular text-right", headerClassName: "text-right", cell: (r: (typeof rows)[number]) => formatCents(r.po.subtotalCents) }] : []),
          { key: "c", header: "Created", cell: (r) => <span className="text-xs text-muted">{formatInTz(r.po.createdAt, tz, "date")}</span> },
        ]}
      />
      <Pagination path="/admin/purchase-orders" page={page} pageSize={PAGE_SIZE} total={total} params={params} />
    </>
  );
}
