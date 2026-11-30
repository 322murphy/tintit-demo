import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { invoices, locations } from "@/lib/db/schema";
import { requireStaff, canAccessLocation } from "@/lib/auth/session";
import { invoiceWithItems } from "@/lib/services/billing";
import { orgTimezone } from "@/lib/services/core";
import { getSetting } from "@/lib/settings";
import { formatCents, percentLabel } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { customerName, formatPhone, titleCase } from "@/lib/utils";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "Print invoice" };

/**
 * Printable invoice / receipt. Rendered as a full-screen white sheet over the
 * staff shell; print CSS hides everything else.
 */
export default async function PrintInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff("invoices.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const db = await getDb();
  const [row] = await db.select({ locationId: invoices.locationId }).from(invoices).where(and(eq(invoices.id, id), eq(invoices.orgId, ctx.orgId))).limit(1);
  if (!row || !canAccessLocation(ctx, row.locationId)) notFound();
  const { invoice: inv, items, payments, credits, customer, balanceCents } = await invoiceWithItems(db, ctx.orgId, id);
  const [loc] = inv.locationId ? await db.select().from(locations).where(eq(locations.id, inv.locationId)).limit(1) : [];
  const company = await getSetting(db, ctx.orgId, "company");
  const policies = await getSetting(db, ctx.orgId, "policies");
  const TZ = loc?.timezone ?? (await orgTimezone(db, ctx.orgId));
  const isReceipt = inv.status === "paid";
  const addr = customer.billingAddress;

  return (
    <div className="print-sheet fixed inset-0 z-[100] overflow-auto bg-neutral-200 print:static print:bg-white">
      <style>{`
        @media print {
          @page { size: letter; margin: 14mm; }
          body * { visibility: hidden !important; }
          .print-sheet, .print-sheet * { visibility: visible !important; }
          .print-sheet { position: absolute !important; inset: 0 !important; overflow: visible !important; }
          .no-print { display: none !important; }
          .print-doc { box-shadow: none !important; margin: 0 !important; max-width: none !important; padding: 0 !important; }
        }
      `}</style>
      <div className="no-print sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-neutral-300 bg-white/95 px-6 py-3 text-sm text-neutral-700 backdrop-blur">
        <a href={`/admin/invoices/${inv.id}`} className="font-medium hover:underline">
          ← Back to invoice
        </a>
        <PrintButton />
      </div>
      <article className="print-doc mx-auto my-8 max-w-[816px] bg-white p-10 text-[13px] leading-relaxed text-neutral-900 shadow-xl" style={{ colorScheme: "light" }}>
        <header className="flex items-start justify-between gap-6 border-b-4 pb-6" style={{ borderColor: "#F5C400" }}>
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={company.logoUrl || "/brand/tint-it-logo.png"} alt={company.name} className="h-12 w-auto" />
            <p className="mt-3 font-semibold">{company.legalName || company.name}</p>
            {loc ? (
              <p className="text-neutral-600">
                {[loc.addressLine1, loc.city, loc.state, loc.postalCode].filter(Boolean).join(", ")}
                <br />
                {[loc.phone ?? company.phone, loc.email ?? company.email].filter(Boolean).join(" · ")}
              </p>
            ) : (
              <p className="text-neutral-600">{[company.phone, company.email].filter(Boolean).join(" · ")}</p>
            )}
          </div>
          <div className="text-right">
            <h1 className="text-3xl font-bold uppercase tracking-tight">{isReceipt ? "Receipt" : inv.status === "draft" ? "Draft invoice" : "Invoice"}</h1>
            <p className="mt-1 font-mono text-base">{inv.number}</p>
            {inv.status === "void" ? <p className="mt-2 inline-block rounded border-2 border-red-600 px-2 font-bold uppercase text-red-600">Void</p> : null}
            {isReceipt ? <p className="mt-2 inline-block rounded border-2 border-green-700 px-2 font-bold uppercase text-green-700">Paid in full</p> : null}
          </div>
        </header>

        <section className="mt-6 grid grid-cols-2 gap-6">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Bill to</p>
            <p className="mt-1 font-semibold">{customerName(customer)}</p>
            <p className="text-neutral-600">
              {[addr.line1, addr.city, addr.state, addr.postalCode].filter(Boolean).join(", ") || null}
              {addr.line1 ? <br /> : null}
              {[customer.email, formatPhone(customer.phone)].filter(Boolean).join(" · ")}
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-right">
            <dt className="text-neutral-500">Issued</dt>
            <dd>{inv.issuedAt ? formatInTz(inv.issuedAt, TZ, "date") : "—"}</dd>
            <dt className="text-neutral-500">Due</dt>
            <dd>{inv.dueAt ? formatInTz(inv.dueAt, TZ, "date") : "—"}</dd>
            <dt className="text-neutral-500">Type</dt>
            <dd>{titleCase(inv.kind)}</dd>
            {inv.poNumber ? (
              <>
                <dt className="text-neutral-500">PO</dt>
                <dd>{inv.poNumber}</dd>
              </>
            ) : null}
          </dl>
        </section>

        <table className="mt-8 w-full border-collapse">
          <thead>
            <tr className="border-b-2 border-neutral-900 text-left text-[11px] uppercase tracking-wider text-neutral-500">
              <th className="py-2 font-semibold">Description</th>
              <th className="py-2 text-right font-semibold">Qty</th>
              <th className="py-2 text-right font-semibold">Unit price</th>
              <th className="py-2 text-right font-semibold">Amount</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it) => (
              <tr key={it.id} className="border-b border-neutral-200">
                <td className="py-2 pr-4">{it.description}</td>
                <td className="py-2 text-right tabular-nums">{Number.isInteger(it.quantity) ? it.quantity : it.quantity.toFixed(2)}</td>
                <td className="py-2 text-right tabular-nums">{formatCents(it.unitPriceCents)}</td>
                <td className="py-2 text-right tabular-nums">{formatCents(it.totalCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <section className="mt-4 flex justify-end">
          <dl className="w-72 space-y-1 tabular-nums">
            <div className="flex justify-between">
              <dt className="text-neutral-600">Subtotal</dt>
              <dd>{formatCents(inv.subtotalCents)}</dd>
            </div>
            {inv.discountCents ? (
              <div className="flex justify-between">
                <dt className="text-neutral-600">Discount</dt>
                <dd>−{formatCents(inv.discountCents)}</dd>
              </div>
            ) : null}
            <div className="flex justify-between">
              <dt className="text-neutral-600">Tax{loc?.taxRateBps ? ` (${percentLabel(loc.taxRateBps)})` : ""}</dt>
              <dd>{formatCents(inv.taxCents)}</dd>
            </div>
            <div className="flex justify-between border-t-2 border-neutral-900 pt-1 text-base font-bold">
              <dt>Total</dt>
              <dd>{formatCents(inv.totalCents)}</dd>
            </div>
            {payments.map(({ payment: p, alloc }) => (
              <div key={alloc.id} className="flex justify-between text-neutral-600">
                <dt>
                  Paid {formatInTz(p.receivedAt, TZ, "date")} · {titleCase(p.method)}
                </dt>
                <dd>−{formatCents(alloc.amountCents)}</dd>
              </div>
            ))}
            {credits.map((c) => (
              <div key={c.id} className="flex justify-between text-neutral-600">
                <dt>Credit {c.number}</dt>
                <dd>−{formatCents(c.amountCents)}</dd>
              </div>
            ))}
            <div className="flex justify-between border-t border-neutral-300 pt-1 text-base font-bold">
              <dt>Balance due</dt>
              <dd>{formatCents(["void", "draft"].includes(inv.status) ? 0 : balanceCents)}</dd>
            </div>
          </dl>
        </section>

        {inv.notes ? (
          <section className="mt-8">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Notes</p>
            <p className="mt-1 whitespace-pre-wrap text-neutral-700">{inv.notes}</p>
          </section>
        ) : null}
        {policies.refundPolicy ? (
          <section className="mt-6">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Refund policy</p>
            <p className="mt-1 whitespace-pre-wrap text-xs text-neutral-600">{policies.refundPolicy}</p>
          </section>
        ) : null}
        <footer className="mt-10 border-t border-neutral-200 pt-4 text-center text-xs text-neutral-500">
          Thank you for choosing {company.name}.{balanceCents > 0 && !["void", "draft"].includes(inv.status) ? " Pay online using the secure link we sent you, or at the shop." : ""}
        </footer>
      </article>
    </div>
  );
}
