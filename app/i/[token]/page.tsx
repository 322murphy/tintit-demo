import type { Metadata } from "next";
import { CalendarCheck } from "lucide-react";
import { getDb } from "@/lib/db";
import { loadInvoiceDoc, shopContact } from "@/lib/services/portal";
import { paymentProvider } from "@/lib/integrations/payments";
import { formatCents } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { customerName, titleCase, vehicleLabel } from "@/lib/utils";
import { buttonClass } from "@/components/ui/button";
import { Banner, DocPage, InvalidLink, MetaGrid, Paper, TotalsTable } from "@/components/documents/doc-shell";
import { CheckoutConfirming, InvoicePay } from "@/components/documents/invoice-pay";
import { TrackEvent } from "@/components/documents/track-event";
import { openBookingFromInvoice } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Invoice", robots: { index: false, follow: false } };

const STATUS_STYLE: Record<string, string> = {
  paid: "bg-green-100 text-green-800",
  partially_paid: "bg-blue-100 text-blue-800",
  overdue: "bg-red-100 text-red-800",
  void: "bg-black/10 text-black/60",
  refunded: "bg-black/10 text-black/60",
};

export default async function InvoicePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ checkout?: string }> }) {
  const { token } = await params;
  const { checkout } = await searchParams;
  const db = await getDb();
  const doc = await loadInvoiceDoc(db, token);
  const company = await shopContact(db, doc?.orgId);
  if (!doc) return <InvalidLink company={company} what="invoice" />;

  const inv = doc.invoice;
  const tz = doc.location?.timezone ?? company.timezone;
  const provider = paymentProvider();
  const recentSession = doc.latestSession && Date.now() - doc.latestSession.createdAt.getTime() < 2 * 3600_000 ? doc.latestSession : null;
  const confirming = checkout === "success" && recentSession?.status === "open";
  const confirmed = checkout === "success" && recentSession?.status === "complete";
  const paid = inv.status === "paid";
  const payable = doc.balanceCents > 0 && !["void", "draft", "refunded"].includes(inv.status);
  const isDeposit = inv.kind === "deposit";
  const appt = doc.appointment;
  const title = isDeposit ? "Deposit invoice" : inv.kind === "consolidated" ? "Statement" : "Invoice";

  return (
    <DocPage>
      <div className="space-y-4">
        {confirming ? <CheckoutConfirming /> : null}
        {confirmed ? (
          <>
            <Banner tone="success" title={paid ? (isDeposit ? "Deposit paid — thank you!" : "Payment complete — thank you!") : "Payment received — thank you!"}>
              {isDeposit && appt?.status === "confirmed" ? `Your appointment on ${formatInTz(appt.startsAt, tz, "datetime")} is confirmed.` : "A receipt is below. You can print it or save it as a PDF."}
            </Banner>
            <TrackEvent event={isDeposit ? "deposit_paid" : "purchase_completed"} dedupeKey={`${inv.id}:${recentSession!.id}`} params={{ value: Math.round(recentSession!.amountCents / 100) }} />
            {isDeposit && appt?.status === "confirmed" ? <TrackEvent event="appointment_confirmed" dedupeKey={appt.id} /> : null}
          </>
        ) : null}
        {checkout === "cancelled" ? <Banner tone="warning" title="Checkout cancelled">No payment was taken. You can try again whenever you&apos;re ready.</Banner> : null}

        <Paper company={company} docLabel={paid ? "Receipt" : title}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="font-display text-3xl font-bold uppercase leading-none sm:text-4xl">{paid ? "Paid in full" : title}</h1>
              <p className="mt-2 font-mono text-sm text-black/55">{inv.number}</p>
            </div>
            <span className={`rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider ${STATUS_STYLE[inv.status] ?? "bg-amber-100 text-amber-900"}`}>{titleCase(inv.status)}</span>
          </div>
          <div className="mt-6 rounded-xl bg-black/[0.03] p-4">
            <MetaGrid
              items={[
                { label: "Billed to", value: customerName(doc.customer) },
                { label: "Issued", value: formatInTz(inv.issuedAt ?? inv.createdAt, tz, "date") },
                { label: paid ? "Paid" : "Due", value: paid && doc.payments[0] ? formatInTz(doc.payments[0].payment.receivedAt, tz, "date") : inv.dueAt ? formatInTz(inv.dueAt, tz, "date") : "On receipt" },
                { label: doc.vehicle ? "Vehicle" : "Reference", value: doc.vehicle ? vehicleLabel(doc.vehicle) : (doc.job?.number ?? inv.poNumber ?? "—") },
              ]}
            />
          </div>

          <table className="mt-8 w-full text-sm">
            <thead>
              <tr className="border-b border-black/15 text-left text-[11px] uppercase tracking-wider text-black/45">
                <th scope="col" className="py-2 font-semibold">Description</th>
                <th scope="col" className="w-16 py-2 text-right font-semibold">Qty</th>
                <th scope="col" className="w-28 py-2 text-right font-semibold">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/8">
              {doc.items.map((i) => (
                <tr key={i.id}>
                  <td className="py-2.5 pr-3">{i.description}</td>
                  <td className="tabular py-2.5 text-right text-black/60">{i.quantity}</td>
                  <td className="tabular py-2.5 text-right">{formatCents(i.totalCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="mt-6">
            <TotalsTable
              rows={[
                { label: "Subtotal", value: formatCents(inv.subtotalCents) },
                ...(inv.discountCents > 0 ? [{ label: "Discount", value: `−${formatCents(inv.discountCents)}`, tone: "success" as const }] : []),
                { label: "Tax", value: formatCents(inv.taxCents), tone: "muted" as const },
                { label: "Total", value: formatCents(inv.totalCents), strong: true },
                ...doc.payments.map((p) => ({ label: `Payment · ${formatInTz(p.payment.receivedAt, tz, "date")}${p.payment.provider === "sandbox" ? " (demo sandbox)" : ""}`, value: `−${formatCents(p.alloc.amountCents)}`, tone: "success" as const })),
                ...doc.credits.map((c) => ({ label: `Credit · ${c.reason}`, value: `−${formatCents(c.amountCents)}`, tone: "success" as const })),
                { label: "Balance due", value: formatCents(doc.balanceCents), strong: true },
              ]}
            />
          </div>

          {inv.notes ? <p className="mt-6 whitespace-pre-line text-xs text-black/55">{inv.notes}</p> : null}
          {inv.status === "void" ? <p className="mt-6 rounded-lg bg-black/5 p-3 text-sm text-black/60">This invoice was voided{inv.voidReason ? `: ${inv.voidReason}` : "."} Nothing is due.</p> : null}

          {payable && !confirming ? (
            <div className="no-print mt-8">
              {provider === "none" ? (
                <p className="rounded-xl border border-black/12 bg-[#fafaf8] p-4 text-sm">Online payments aren&apos;t available right now. Please call {company.phone || "us"} to pay by card.</p>
              ) : (
                <InvoicePay token={token} balanceCents={doc.balanceCents} allowPartial={!isDeposit} sandbox={provider === "sandbox"} />
              )}
            </div>
          ) : null}

          {isDeposit && appt ? (
            <form action={openBookingFromInvoice} className="no-print mt-6 flex flex-col gap-3 rounded-xl border border-black/12 p-4 sm:flex-row sm:items-center sm:justify-between">
              <input type="hidden" name="token" value={token} />
              <div className="flex items-start gap-3">
                <CalendarCheck className="mt-0.5 size-5 shrink-0" aria-hidden />
                <div className="text-sm">
                  <p className="font-semibold">{appt.status === "pending_deposit" ? "Your time is on hold" : appt.status === "confirmed" ? "Appointment confirmed" : titleCase(appt.status)}</p>
                  <p className="text-black/60">
                    {formatInTz(appt.startsAt, tz, "datetime")}
                    {doc.location ? ` · ${doc.location.name}` : ""}
                    {appt.status === "pending_deposit" && appt.holdExpiresAt ? ` · held until ${formatInTz(appt.holdExpiresAt, tz, "time")}` : ""}
                  </p>
                </div>
              </div>
              <button type="submit" className={buttonClass("outline", "md")}>
                Manage booking
              </button>
            </form>
          ) : null}
        </Paper>
      </div>
    </DocPage>
  );
}
