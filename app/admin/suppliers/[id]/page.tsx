import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, desc, eq } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { inventoryItems, purchaseOrderItems, purchaseOrders, suppliers } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { orgTimezone } from "@/lib/services/core";
import { PO_STATUS_LABELS } from "@/lib/services/purchasing";
import { Badge, Card, CardBody, CardHeader, DataTable, DefinitionList, PageHeader, Stat, StatusBadge, Tabs } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { formatQty } from "@/components/ops/styles";
import { formatCents } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { cn, formatPhone, titleCase } from "@/lib/utils";
import { SupplierForm } from "../supplier-form";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const db = await getDb();
  const [s] = await db.select({ name: suppliers.name }).from(suppliers).where(eq(suppliers.id, id)).limit(1);
  return { title: s?.name ?? "Supplier" };
}

export default async function SupplierPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireStaff("purchasing.view");
  const { id } = await params;
  const { tab = "overview" } = await searchParams;
  const db = await getDb();
  const [s] = await db.select().from(suppliers).where(and(eq(suppliers.id, id), eq(suppliers.orgId, ctx.orgId))).limit(1);
  if (!s) notFound();
  const tz = await orgTimezone(db, ctx.orgId);
  const canFin = can(ctx, "financials.view");
  const canEdit = can(ctx, "purchasing.update");

  const [items, pos, costLines] = await Promise.all([
    db.select().from(inventoryItems).where(and(eq(inventoryItems.orgId, ctx.orgId), eq(inventoryItems.supplierId, s.id))).orderBy(asc(inventoryItems.name)),
    db.select().from(purchaseOrders).where(and(eq(purchaseOrders.orgId, ctx.orgId), eq(purchaseOrders.supplierId, s.id))).orderBy(desc(purchaseOrders.createdAt)),
    db
      .select({ l: purchaseOrderItems, po: { id: purchaseOrders.id, number: purchaseOrders.number, createdAt: purchaseOrders.createdAt, status: purchaseOrders.status }, item: { id: inventoryItems.id, name: inventoryItems.name, unit: inventoryItems.unit } })
      .from(purchaseOrderItems)
      .innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderItems.purchaseOrderId))
      .innerJoin(inventoryItems, eq(inventoryItems.id, purchaseOrderItems.itemId))
      .where(and(eq(purchaseOrders.orgId, ctx.orgId), eq(purchaseOrders.supplierId, s.id)))
      .orderBy(asc(inventoryItems.name), desc(purchaseOrders.createdAt)),
  ]);
  const spend = pos.filter((p) => ["sent", "partial", "received"].includes(p.status)).reduce((sum, p) => sum + p.subtotalCents, 0);
  const open = pos.filter((p) => ["draft", "pending_approval", "approved", "sent", "partial"].includes(p.status));
  const byItem = new Map<string, { name: string; unit: string; points: { po: string; poId: string; date: Date; cost: number; status: string }[] }>();
  for (const c of costLines.filter((c) => c.po.status !== "cancelled")) {
    const cur = byItem.get(c.item.id) ?? { name: c.item.name, unit: c.item.unit, points: [] };
    cur.points.push({ po: c.po.number, poId: c.po.id, date: c.po.createdAt, cost: c.l.unitCostCents, status: c.po.status });
    byItem.set(c.item.id, cur);
  }

  const tabs = [
    { key: "overview", label: "Overview" },
    { key: "items", label: "Supplied items", count: items.length },
    { key: "orders", label: "Purchase history", count: pos.length },
    ...(canFin ? [{ key: "costs", label: "Cost history" }] : []),
    ...(canEdit ? [{ key: "edit", label: "Edit" }] : []),
  ].map((t) => ({ ...t, href: `/admin/suppliers/${s.id}?tab=${t.key}` }));

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Suppliers", href: "/admin/suppliers" }, { label: s.name }]}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {s.name}
            {!s.isActive ? <Badge>Inactive</Badge> : null}
            {s.isSample ? <Badge tone="warning">Sample</Badge> : null}
          </span>
        }
        description={[s.contactName, s.email, formatPhone(s.phone)].filter(Boolean).join(" · ") || "No contact details yet"}
        actions={
          can(ctx, "purchasing.create") && s.isActive ? (
            <LinkButton href={`/admin/purchase-orders/new?supplierId=${s.id}`} size="sm">
              <Plus className="size-4" aria-hidden /> New purchase order
            </LinkButton>
          ) : null
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Lead time" value={`${s.leadTimeDays} days`} />
        <Stat label="Open orders" value={open.length} />
        <Stat label="Items supplied" value={items.length} />
        {canFin ? <Stat label="Purchased to date" value={formatCents(spend)} hint={s.minOrderCents ? `Minimum order ${formatCents(s.minOrderCents)}` : undefined} /> : <Stat label="Orders" value={pos.length} />}
      </div>
      <Tabs tabs={tabs} active={tab} />

      {tab === "overview" ? (
        <Card className="max-w-3xl">
          <CardHeader title="Supplier details" />
          <CardBody>
            <DefinitionList
              items={[
                { label: "Contact", value: s.contactName ?? "—" },
                { label: "Order email", value: s.email ? <a className="hover:underline" href={`mailto:${s.email}`}>{s.email}</a> : "—" },
                { label: "Phone", value: s.phone ? <a className="hover:underline" href={`tel:${s.phone}`}>{formatPhone(s.phone)}</a> : "—" },
                { label: "Website", value: s.website ? <a className="hover:underline" href={s.website} target="_blank" rel="noreferrer">{s.website}</a> : "—" },
                { label: "Payment terms", value: s.paymentTerms ?? "—" },
                { label: "Minimum order", value: canFin ? formatCents(s.minOrderCents) : "—" },
                { label: "Notes", value: s.notes ?? "—" },
              ]}
            />
          </CardBody>
        </Card>
      ) : null}

      {tab === "items" ? (
        <DataTable
          rows={items}
          rowKey={(i) => i.id}
          rowHref={(i) => `/admin/inventory/items/${i.id}`}
          empty={<p className="rounded-xl border border-dashed border-border px-5 py-8 text-center text-sm text-muted">No inventory items list this supplier as preferred.</p>}
          columns={[
            { key: "n", header: "Item", cell: (i) => i.name },
            { key: "s", header: "SKU", cell: (i) => <span className="font-mono text-xs">{i.sku}</span> },
            { key: "k", header: "Kind", cell: (i) => titleCase(i.kind) },
            ...(canFin ? [{ key: "c", header: "Current cost", className: "tabular text-right", headerClassName: "text-right", cell: (i: (typeof items)[number]) => `${formatCents(i.unitCostCents)}/${i.unit}` }] : []),
            { key: "r", header: "Reorder", className: "tabular", cell: (i) => (i.reorderPoint ? `${formatQty(i.reorderPoint)} → ${formatQty(i.reorderQty)}` : "—") },
          ]}
        />
      ) : null}

      {tab === "orders" ? (
        <DataTable
          rows={pos}
          rowKey={(p) => p.id}
          rowHref={(p) => `/admin/purchase-orders/${p.id}`}
          empty={<p className="rounded-xl border border-dashed border-border px-5 py-8 text-center text-sm text-muted">No purchase orders with this supplier yet.</p>}
          columns={[
            { key: "n", header: "PO", cell: (p) => p.number },
            { key: "s", header: "Status", cell: (p) => <StatusBadge status={p.status} label={PO_STATUS_LABELS[p.status]} /> },
            { key: "d", header: "Created", cell: (p) => formatInTz(p.createdAt, tz, "date") },
            { key: "e", header: "Expected", cell: (p) => p.expectedOn ?? "—" },
            { key: "i", header: "Supplier invoice", cell: (p) => p.supplierInvoiceRef ?? "—" },
            ...(canFin ? [{ key: "t", header: "Subtotal", className: "tabular text-right", headerClassName: "text-right", cell: (p: (typeof pos)[number]) => formatCents(p.subtotalCents) }] : []),
          ]}
        />
      ) : null}

      {tab === "costs" && canFin ? (
        byItem.size === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-5 py-8 text-center text-sm text-muted">Cost history builds up as you place orders.</p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {Array.from(byItem, ([itemId, v]) => {
              const latest = v.points[0]?.cost ?? 0;
              const oldest = v.points[v.points.length - 1]?.cost ?? latest;
              const change = oldest ? ((latest - oldest) / oldest) * 100 : 0;
              return (
                <Card key={itemId}>
                  <CardHeader
                    title={<Link href={`/admin/inventory/items/${itemId}`} className="hover:underline">{v.name}</Link>}
                    description={`${v.points.length} order line${v.points.length === 1 ? "" : "s"}`}
                    actions={v.points.length > 1 ? <span className={cn("text-xs font-semibold", change > 0 ? "text-danger" : change < 0 ? "text-success" : "text-muted")}>{change > 0 ? "+" : ""}{change.toFixed(1)}% since first order</span> : null}
                  />
                  <ul className="divide-y divide-border text-sm">
                    {v.points.map((p, i) => (
                      <li key={`${p.poId}-${i}`} className="flex items-center justify-between px-5 py-2">
                        <Link href={`/admin/purchase-orders/${p.poId}`} className="hover:underline">
                          {p.po} <span className="text-xs text-muted">· {formatInTz(p.date, tz, "date")}</span>
                        </Link>
                        <span className="tabular font-medium">
                          {formatCents(p.cost)}/{v.unit}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Card>
              );
            })}
          </div>
        )
      ) : null}

      {tab === "edit" && canEdit ? (
        <Card className="max-w-3xl">
          <CardBody>
            <SupplierForm supplier={s} />
          </CardBody>
        </Card>
      ) : null}
    </>
  );
}
