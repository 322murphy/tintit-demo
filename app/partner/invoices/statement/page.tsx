import { getDb } from "@/lib/db";
import { requirePartner } from "@/lib/auth/session";
import { partnerAccount, partnerInvoices } from "@/lib/services/partner";
import { balanceOf } from "@/lib/services/billing";
import { orgTimezone } from "@/lib/services/core";
import { shopContact } from "@/lib/services/portal";
import { formatCents } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { titleCase } from "@/lib/utils";
import { MetaGrid, Paper, TotalsTable } from "@/components/documents/doc-shell";
import { PrintButton } from "@/components/documents/print-button";

export const metadata = { title: "Account statement" };

export default async function StatementPage() {
  const ctx = await requirePartner();
  const db = await getDb();
  const scope = { orgId: ctx.orgId, fleetAccountId: ctx.fleetAccountId };
  const account = await partnerAccount(db, scope);
  const { invoices, payments } = await partnerInvoices(db, scope);
  const company = await shopContact(db, ctx.orgId);
  const tz = await orgTimezone(db, ctx.orgId);
  const live = invoices.filter((i) => i.status !== "void");
  const billed = live.reduce((s, i) => s + i.totalCents, 0);
  const paid = payments.reduce((s, p) => s + p.alloc.amountCents, 0);
  const credited = live.reduce((s, i) => s + i.creditedCents, 0);
  const balance = live.reduce((s, i) => s + balanceOf(i), 0);
  const now = new Date();
  const overdue = live.filter((i) => balanceOf(i) > 0 && i.dueAt && i.dueAt < now).reduce((s, i) => s + balanceOf(i), 0);
  const addr = account.billingAddress;

  return (
    <div className="space-y-4">
      <div className="no-print flex justify-end">
        <PrintButton label="Print statement" />
      </div>
      <Paper company={company} docLabel="Statement">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-bold uppercase leading-none">Account statement</h1>
            <p className="mt-2 text-sm text-black/60">As of {formatInTz(now, tz, "date")}</p>
          </div>
          <div className="text-right text-sm">
            <p className="font-semibold">{account.name}</p>
            {[addr.line1, [addr.city, addr.state, addr.postalCode].filter(Boolean).join(" ")].filter(Boolean).map((l) => (
              <p key={l} className="text-black/60">
                {l}
              </p>
            ))}
            {account.billingEmail ? <p className="text-black/60">{account.billingEmail}</p> : null}
          </div>
        </div>
        <div className="mt-6 rounded-xl bg-black/[0.03] p-4">
          <MetaGrid
            items={[
              { label: "Terms", value: `Net ${account.paymentTermsDays}` },
              { label: "Credit limit", value: account.creditLimitCents ? formatCents(account.creditLimitCents) : "—" },
              { label: "Past due", value: formatCents(overdue) },
              { label: "Balance due", value: formatCents(balance) },
            ]}
          />
        </div>
        <h2 className="mt-8 text-xs font-bold uppercase tracking-[0.2em] text-black/45">Invoices</h2>
        <table className="mt-2 w-full text-sm">
          <thead>
            <tr className="border-b border-black/15 text-left text-[11px] uppercase tracking-wider text-black/45">
              <th scope="col" className="py-2">Invoice</th>
              <th scope="col" className="py-2">Issued</th>
              <th scope="col" className="py-2">Due</th>
              <th scope="col" className="py-2">Status</th>
              <th scope="col" className="py-2 text-right">Amount</th>
              <th scope="col" className="py-2 text-right">Balance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/8">
            {live.length ? (
              live.map((i) => (
                <tr key={i.id}>
                  <td className="py-2">
                    {i.number}
                    {i.poNumber ? <span className="text-black/50"> · PO {i.poNumber}</span> : null}
                  </td>
                  <td className="py-2">{formatInTz(i.issuedAt ?? i.createdAt, tz, "date")}</td>
                  <td className="py-2">{i.dueAt ? formatInTz(i.dueAt, tz, "date") : "—"}</td>
                  <td className="py-2">{titleCase(i.status)}</td>
                  <td className="tabular py-2 text-right">{formatCents(i.totalCents)}</td>
                  <td className="tabular py-2 text-right">{formatCents(balanceOf(i))}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={6} className="py-6 text-center text-black/50">
                  No invoices on this account yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <h2 className="mt-8 text-xs font-bold uppercase tracking-[0.2em] text-black/45">Payments</h2>
        <table className="mt-2 w-full text-sm">
          <tbody className="divide-y divide-black/8">
            {payments.length ? (
              payments.map((p) => (
                <tr key={p.alloc.id}>
                  <td className="py-2">{formatInTz(p.payment.receivedAt, tz, "date")}</td>
                  <td className="py-2">{invoices.find((i) => i.id === p.alloc.invoiceId)?.number}</td>
                  <td className="py-2 capitalize">
                    {p.payment.method}
                    {p.payment.reference ? ` · ${p.payment.reference}` : ""}
                  </td>
                  <td className="tabular py-2 text-right">−{formatCents(p.alloc.amountCents)}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td className="py-4 text-center text-black/50">No payments recorded.</td>
              </tr>
            )}
          </tbody>
        </table>
        <div className="mt-8">
          <TotalsTable
            rows={[
              { label: "Total billed", value: formatCents(billed) },
              { label: "Payments", value: `−${formatCents(paid)}`, tone: "success" },
              ...(credited ? [{ label: "Credits", value: `−${formatCents(credited)}`, tone: "success" as const }] : []),
              { label: "Balance due", value: formatCents(balance), strong: true },
            ]}
          />
        </div>
      </Paper>
    </div>
  );
}
