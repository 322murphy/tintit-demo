import type { Metadata } from "next";
import { and, asc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { inventoryItems, purchaseOrders, suppliers } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { Badge, DataTable, EmptyState, FilterBar, PageHeader, strParam } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { formatCents } from "@/lib/money";
import { formatPhone } from "@/lib/utils";

export const metadata: Metadata = { title: "Suppliers" };

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("purchasing.view");
  const params = await searchParams;
  const db = await getDb();
  const q = strParam(params.q);
  const where: SQL[] = [eq(suppliers.orgId, ctx.orgId)];
  if (params.inactive !== "1") where.push(eq(suppliers.isActive, true));
  if (q) where.push(or(ilike(suppliers.name, `%${q}%`), ilike(suppliers.contactName, `%${q}%`), ilike(suppliers.email, `%${q}%`))!);
  const rows = await db
    .select({
      s: suppliers,
      items: sql<number>`(select count(*) from ${inventoryItems} where ${inventoryItems.supplierId} = ${suppliers.id})::int`,
      openPos: sql<number>`(select count(*) from ${purchaseOrders} where ${purchaseOrders.supplierId} = ${suppliers.id} and ${purchaseOrders.status} in ('draft','pending_approval','approved','sent','partial'))::int`,
      spend: sql<number>`coalesce((select sum(${purchaseOrders.subtotalCents}) from ${purchaseOrders} where ${purchaseOrders.supplierId} = ${suppliers.id} and ${purchaseOrders.status} in ('sent','partial','received')), 0)::int`,
    })
    .from(suppliers)
    .where(and(...where))
    .orderBy(asc(suppliers.name));
  const canFin = can(ctx, "financials.view");

  return (
    <>
      <PageHeader
        title="Suppliers"
        description="Film distributors and tool & chemical vendors — terms, lead times, what they supply and what you've paid."
        actions={
          can(ctx, "purchasing.create") ? (
            <LinkButton href="/admin/suppliers/new" size="sm">
              <Plus className="size-4" aria-hidden /> New supplier
            </LinkButton>
          ) : null
        }
      />
      <FilterBar path="/admin/suppliers" params={params} searchPlaceholder="Name, contact or email…">
        <label className="flex h-9 items-center gap-2 rounded-lg border border-border-strong bg-surface px-3 text-sm">
          <input type="checkbox" name="inactive" value="1" defaultChecked={params.inactive === "1"} className="accent-[var(--brand)]" /> Include inactive
        </label>
      </FilterBar>
      <DataTable
        rows={rows}
        rowKey={(r) => r.s.id}
        rowHref={(r) => `/admin/suppliers/${r.s.id}`}
        empty={<EmptyState title={q ? "No suppliers match" : "No suppliers yet"} description="Add the distributors you buy film and supplies from." />}
        columns={[
          {
            key: "n",
            header: "Supplier",
            cell: (r) => (
              <span className="flex items-center gap-2">
                {r.s.name}
                {!r.s.isActive ? <Badge>Inactive</Badge> : null}
                {r.s.isSample ? <Badge tone="warning">Sample</Badge> : null}
              </span>
            ),
          },
          { key: "c", header: "Contact", cell: (r) => <div className="text-xs text-muted"><div>{r.s.contactName ?? "—"}</div><div>{[r.s.email, formatPhone(r.s.phone)].filter(Boolean).join(" · ")}</div></div> },
          { key: "t", header: "Terms", cell: (r) => <span className="text-xs">{r.s.paymentTerms ?? "—"}</span> },
          { key: "lt", header: "Lead time", className: "tabular", cell: (r) => `${r.s.leadTimeDays} d` },
          { key: "i", header: "Items", className: "tabular", cell: (r) => r.items },
          { key: "o", header: "Open POs", className: "tabular", cell: (r) => (r.openPos ? <Badge tone="info">{r.openPos}</Badge> : <span className="text-faint">—</span>) },
          ...(canFin ? [{ key: "sp", header: "Purchased", className: "tabular text-right", headerClassName: "text-right", cell: (r: (typeof rows)[number]) => formatCents(r.spend) }] : []),
        ]}
      />
    </>
  );
}
