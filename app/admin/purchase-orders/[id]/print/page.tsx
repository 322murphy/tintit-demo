import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { inventoryItems, locations, purchaseOrderItems, purchaseOrders, suppliers, users } from "@/lib/db/schema";
import { requireStaff, canAccessLocation } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { orgTimezone } from "@/lib/services/core";
import { PO_STATUS_LABELS } from "@/lib/services/purchasing";
import { PrintButton } from "@/components/ops/misc";
import { PrintChrome } from "@/components/ops/print-chrome";
import { formatQty } from "@/components/ops/styles";
import { formatCents } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { LinkButton } from "@/components/ui/button";

export const metadata: Metadata = { title: "Print purchase order" };

export default async function PoPrintPage({ params }: { params: Promise<{ id: string }> }) {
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
  const [company, tz, lines] = await Promise.all([
    getSetting(db, ctx.orgId, "company"),
    orgTimezone(db, ctx.orgId),
    db.select({ l: purchaseOrderItems, sku: inventoryItems.sku, unit: inventoryItems.unit }).from(purchaseOrderItems).innerJoin(inventoryItems, eq(inventoryItems.id, purchaseOrderItems.itemId)).where(eq(purchaseOrderItems.purchaseOrderId, po.id)).orderBy(asc(purchaseOrderItems.description)),
  ]);
  const ids = [po.approvedBy, po.createdBy].filter((x): x is string => Boolean(x));
  const people = ids.length ? await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, ids)) : [];

  return (
    <>
      <PrintChrome />
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <LinkButton href={`/admin/purchase-orders/${po.id}`} size="sm" variant="outline">
          Back to order
        </LinkButton>
        <PrintButton label="Print / save PDF" variant="primary" />
        {po.status === "draft" || po.status === "pending_approval" ? <span className="text-sm text-warning">This order isn&apos;t approved yet — the printout is marked {PO_STATUS_LABELS[po.status].toUpperCase()}.</span> : null}
      </div>
      <article className="print-doc mx-auto max-w-3xl rounded-xl border border-border bg-white p-8 text-[13px] text-neutral-900 shadow-sm">
        <header className="flex items-start justify-between gap-6 border-b border-neutral-200 pb-5">
          <div>
            <p className="text-xl font-extrabold tracking-tight">{company.name}</p>
            {company.legalName ? <p className="text-neutral-600">{company.legalName}</p> : null}
            <p className="text-neutral-600">{[company.phone, company.email].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="text-right">
            <p className="text-2xl font-bold">PURCHASE ORDER</p>
            <p className="font-mono text-base">{po.number}</p>
            <p className="text-neutral-600">Date {formatInTz(po.createdAt, tz, "date")}</p>
            {["draft", "pending_approval", "cancelled"].includes(po.status) ? <p className="mt-1 inline-block rounded border border-red-600 px-2 py-0.5 text-xs font-bold text-red-700">{PO_STATUS_LABELS[po.status].toUpperCase()}</p> : null}
          </div>
        </header>
        <section className="grid grid-cols-2 gap-6 py-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500">Supplier</p>
            <p className="font-semibold">{supplier.name}</p>
            {supplier.contactName ? <p>{supplier.contactName}</p> : null}
            <p className="text-neutral-600">{[supplier.email, supplier.phone].filter(Boolean).join(" · ")}</p>
            {supplier.paymentTerms ? <p className="text-neutral-600">Terms: {supplier.paymentTerms}</p> : null}
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500">Ship to</p>
            <p className="font-semibold">
              {company.name} — {loc.name}
            </p>
            <p>{[loc.addressLine1, loc.addressLine2].filter(Boolean).join(", ")}</p>
            <p>{[loc.city, loc.state, loc.postalCode].filter(Boolean).join(", ")}</p>
            {po.expectedOn ? <p className="mt-1 text-neutral-600">Requested delivery: {po.expectedOn}</p> : null}
          </div>
        </section>
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-y border-neutral-300 text-left text-xs uppercase tracking-wider text-neutral-500">
              <th className="py-2 pr-2 font-semibold">Item</th>
              <th className="py-2 pr-2 font-semibold">SKU</th>
              <th className="py-2 pr-2 text-right font-semibold">Qty</th>
              <th className="py-2 pr-2 text-right font-semibold">Unit</th>
              <th className="py-2 text-right font-semibold">Amount</th>
            </tr>
          </thead>
          <tbody>
            {lines.map(({ l, sku, unit }) => (
              <tr key={l.id} className="border-b border-neutral-200 align-top">
                <td className="py-2 pr-2">
                  {l.description}
                  {l.rollLengthFt ? (
                    <span className="block text-xs text-neutral-500">
                      {Math.round(l.quantityOrdered / l.rollLengthFt)} roll(s) · {l.rollWidthIn ?? "?"}&quot; × {l.rollLengthFt} ft
                    </span>
                  ) : null}
                </td>
                <td className="py-2 pr-2 font-mono text-xs">{sku}</td>
                <td className="py-2 pr-2 text-right tabular-nums">{formatQty(l.quantityOrdered, unit)}</td>
                <td className="py-2 pr-2 text-right tabular-nums">{formatCents(l.unitCostCents)}</td>
                <td className="py-2 text-right tabular-nums">{formatCents(Math.round(l.quantityOrdered * l.unitCostCents))}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4} className="py-3 pr-2 text-right font-semibold">
                Subtotal
              </td>
              <td className="py-3 text-right text-base font-bold tabular-nums">{formatCents(po.subtotalCents)}</td>
            </tr>
          </tfoot>
        </table>
        {po.notes ? (
          <section className="mt-4 rounded border border-neutral-200 p-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500">Notes</p>
            <p className="whitespace-pre-wrap">{po.notes}</p>
          </section>
        ) : null}
        <footer className="mt-8 grid grid-cols-2 gap-6 text-xs text-neutral-600">
          <p>Prepared by: {people.find((p) => p.id === po.createdBy)?.name ?? "—"}</p>
          <p className="text-right">Approved by: {po.approvedAt ? `${people.find((p) => p.id === po.approvedBy)?.name ?? "—"} on ${formatInTz(po.approvedAt, tz, "date")}` : "________________________"}</p>
        </footer>
      </article>
    </>
  );
}
