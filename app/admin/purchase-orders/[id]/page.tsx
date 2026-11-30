import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { Printer } from "lucide-react";
import { getDb } from "@/lib/db";
import { filmRolls, inventoryItems, inventoryTransactions, locations, purchaseOrderItems, purchaseOrders, receivingRecords, suppliers, users } from "@/lib/db/schema";
import { requireStaff, can, canAccessLocation } from "@/lib/auth/session";
import { orgTimezone } from "@/lib/services/core";
import { PO_STATUS_LABELS } from "@/lib/services/purchasing";
import { Alert, Card, CardBody, CardHeader, DataTable, DefinitionList, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { formatQty } from "@/components/ops/styles";
import { formatCents } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { InvoiceRefForm, PoActions, ReceiveForm } from "./panels";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const db = await getDb();
  const [po] = await db.select({ number: purchaseOrders.number }).from(purchaseOrders).where(eq(purchaseOrders.id, id)).limit(1);
  return { title: po?.number ?? "Purchase order" };
}

export default async function PoPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff("purchasing.view");
  const { id } = await params;
  const db = await getDb();
  const [row] = await db
    .select({ po: purchaseOrders, supplier: suppliers, loc: locations })
    .from(purchaseOrders)
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .innerJoin(locations, eq(locations.id, purchaseOrders.locationId))
    .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.orgId, ctx.orgId)))
    .limit(1);
  if (!row || !canAccessLocation(ctx, row.po.locationId)) notFound();
  const { po, supplier, loc } = row;
  const tz = await orgTimezone(db, ctx.orgId);
  const canFin = can(ctx, "financials.view");
  const canUpdate = can(ctx, "purchasing.update");
  const canReceive = canUpdate && can(ctx, "inventory.update");

  const [lines, receipts, rolls] = await Promise.all([
    db.select({ l: purchaseOrderItems, item: inventoryItems }).from(purchaseOrderItems).innerJoin(inventoryItems, eq(inventoryItems.id, purchaseOrderItems.itemId)).where(eq(purchaseOrderItems.purchaseOrderId, po.id)).orderBy(asc(purchaseOrderItems.description)),
    db.select({ r: receivingRecords, line: purchaseOrderItems.description, by: users.name }).from(receivingRecords).innerJoin(purchaseOrderItems, eq(purchaseOrderItems.id, receivingRecords.purchaseOrderItemId)).leftJoin(users, eq(users.id, receivingRecords.receivedBy)).where(eq(receivingRecords.purchaseOrderId, po.id)).orderBy(desc(receivingRecords.receivedAt)),
    db.select({ roll: filmRolls }).from(inventoryTransactions).innerJoin(filmRolls, eq(filmRolls.id, inventoryTransactions.rollId)).where(and(eq(inventoryTransactions.purchaseOrderId, po.id), isNotNull(inventoryTransactions.rollId))).orderBy(asc(filmRolls.code)),
  ]);
  const peopleIds = [po.createdBy, po.approvedBy].filter((x): x is string => Boolean(x));
  const people = peopleIds.length ? await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, peopleIds)) : [];
  const nameOf = (uid: string | null) => people.find((p) => p.id === uid)?.name ?? "—";
  const outstanding = lines.filter((x) => x.l.quantityOrdered - x.l.quantityReceived > 0.0001);

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Purchase orders", href: "/admin/purchase-orders" }, { label: po.number }]}
        title={
          <span className="flex items-center gap-2">
            {po.number}
            <StatusBadge status={po.status} label={PO_STATUS_LABELS[po.status]} />
          </span>
        }
        description={
          <span>
            {can(ctx, "purchasing.view") ? (
              <Link href={`/admin/suppliers/${supplier.id}`} className="font-medium text-fg hover:underline">
                {supplier.name}
              </Link>
            ) : (
              supplier.name
            )}{" "}
            · ship to {loc.name}
            {canFin ? ` · ${formatCents(po.subtotalCents)}` : ""}
          </span>
        }
        actions={
          <>
            <PoActions poId={po.id} status={po.status} canUpdate={canUpdate} canApprove={can(ctx, "purchasing.approve")} supplierEmail={supplier.email} />
            <LinkButton href={`/admin/purchase-orders/${po.id}/print`} size="sm" variant="outline">
              <Printer className="size-4" aria-hidden /> Print
            </LinkButton>
          </>
        }
      />
      {po.status === "pending_approval" ? (
        <Alert tone="warning" className="mb-4" title="Awaiting approval">
          A purchasing approver must approve this order before it can be sent.
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Line items" />
            <DataTable
              className="rounded-none border-0"
              rows={lines}
              rowKey={(x) => x.l.id}
              columns={[
                {
                  key: "d",
                  header: "Item",
                  cell: (x) => (
                    <span>
                      <span className="block font-medium">{x.l.description}</span>
                      <Link href={`/admin/inventory/items/${x.item.id}`} className="text-xs text-muted hover:underline">
                        {x.item.sku}
                      </Link>
                      {x.l.rollLengthFt ? <span className="text-xs text-muted"> · {x.l.rollWidthIn ?? "?"}&quot; × {x.l.rollLengthFt} ft rolls</span> : null}
                    </span>
                  ),
                },
                { key: "o", header: "Ordered", className: "tabular", cell: (x) => formatQty(x.l.quantityOrdered, x.item.unit) },
                { key: "r", header: "Received", className: "tabular", cell: (x) => <span className={x.l.quantityReceived >= x.l.quantityOrdered ? "text-success" : undefined}>{formatQty(x.l.quantityReceived)}</span> },
                ...(canFin
                  ? [
                      { key: "u", header: "Unit cost", className: "tabular text-right", headerClassName: "text-right", cell: (x: (typeof lines)[number]) => formatCents(x.l.unitCostCents) },
                      { key: "t", header: "Total", className: "tabular text-right", headerClassName: "text-right", cell: (x: (typeof lines)[number]) => formatCents(Math.round(x.l.quantityOrdered * x.l.unitCostCents)) },
                    ]
                  : []),
              ]}
            />
            {canFin ? (
              <div className="flex justify-end border-t border-border px-5 py-3 text-sm font-semibold">
                Subtotal <span className="tabular ml-6">{formatCents(po.subtotalCents)}</span>
              </div>
            ) : null}
          </Card>

          {canReceive && ["approved", "sent", "partial"].includes(po.status) && outstanding.length ? (
            <Card>
              <CardHeader title="Receive stock" description="Enter what arrived. Partial deliveries are fine — the order stays open until everything is in." />
              <CardBody>
                <ReceiveForm poId={po.id} lines={outstanding.map((x) => ({ id: x.l.id, description: x.l.description, unit: x.item.unit, outstanding: x.l.quantityOrdered - x.l.quantityReceived, rollLengthFt: x.l.rollLengthFt, isFilm: x.item.kind === "film" }))} />
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="Receiving history" />
            <DataTable
              className="rounded-none border-0"
              rows={receipts}
              rowKey={(x) => x.r.id}
              empty={<p className="px-5 py-6 text-sm text-muted">Nothing received yet.</p>}
              columns={[
                { key: "d", header: "When", cell: (x) => <span className="text-xs text-muted">{formatInTz(x.r.receivedAt, tz, "short")}</span> },
                { key: "l", header: "Line", cell: (x) => x.line },
                { key: "q", header: "Quantity", className: "tabular", cell: (x) => formatQty(x.r.quantity) },
                { key: "b", header: "By", cell: (x) => x.by ?? "—" },
                { key: "n", header: "Notes", cell: (x) => <span className="text-xs text-muted">{x.r.notes ?? ""}</span> },
              ]}
            />
          </Card>

          {rolls.length ? (
            <Card>
              <CardHeader title="Rolls created from this order" />
              <DataTable
                className="rounded-none border-0"
                rows={rolls}
                rowKey={(x) => x.roll.id}
                rowHref={(x) => `/admin/inventory/rolls/${x.roll.id}`}
                columns={[
                  { key: "c", header: "Roll", cell: (x) => <span className="font-mono">{x.roll.code}</span> },
                  { key: "w", header: "Size", cell: (x) => `${x.roll.widthIn}" × ${x.roll.originalLengthFt} ft` },
                  { key: "lot", header: "Lot", cell: (x) => x.roll.lotNumber ?? "—" },
                  { key: "rem", header: "Remaining", className: "tabular", cell: (x) => `${x.roll.remainingFt.toFixed(1)} ft` },
                  { key: "s", header: "Status", cell: (x) => <StatusBadge status={x.roll.status} /> },
                ]}
              />
            </Card>
          ) : null}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Order details" />
            <CardBody>
              <DefinitionList
                className="sm:grid-cols-1"
                items={[
                  { label: "Expected delivery", value: po.expectedOn ?? "—" },
                  { label: "Created", value: `${formatInTz(po.createdAt, tz, "short")} by ${nameOf(po.createdBy)}` },
                  { label: "Approved", value: po.approvedAt ? `${formatInTz(po.approvedAt, tz, "short")} by ${nameOf(po.approvedBy)}` : "Not yet" },
                  { label: "Sent", value: po.sentAt ? formatInTz(po.sentAt, tz, "short") : "Not yet" },
                  { label: "Notes", value: po.notes ?? "—" },
                ]}
              />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Supplier" />
            <CardBody>
              <DefinitionList
                className="sm:grid-cols-1"
                items={[
                  { label: "Contact", value: [supplier.contactName, supplier.email, supplier.phone].filter(Boolean).join(" · ") || "—" },
                  { label: "Payment terms", value: supplier.paymentTerms ?? "—" },
                  { label: "Lead time", value: `${supplier.leadTimeDays} days` },
                ]}
              />
              {canUpdate && po.status !== "cancelled" ? (
                <div className="mt-4">
                  <InvoiceRefForm poId={po.id} value={po.supplierInvoiceRef} />
                </div>
              ) : po.supplierInvoiceRef ? (
                <p className="mt-3 text-sm">Supplier invoice: {po.supplierInvoiceRef}</p>
              ) : null}
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
