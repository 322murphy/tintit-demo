import Link from "next/link";
import { Receipt } from "lucide-react";
import { getDb } from "@/lib/db";
import { requirePartner } from "@/lib/auth/session";
import { partnerInvoices } from "@/lib/services/partner";
import { balanceOf } from "@/lib/services/billing";
import { orgTimezone } from "@/lib/services/core";
import { formatCents } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { buttonClass } from "@/components/ui/button";
import { EmptyState, StatusBadge } from "@/components/ui/primitives";
import { PortalTitle } from "@/components/portal/shell";
import { openPartnerInvoice } from "../actions";

export const metadata = { title: "Invoices" };

export default async function PartnerInvoicesPage() {
  const ctx = await requirePartner();
  const db = await getDb();
  const { invoices } = await partnerInvoices(db, { orgId: ctx.orgId, fleetAccountId: ctx.fleetAccountId });
  const tz = await orgTimezone(db, ctx.orgId);
  const visible = invoices.filter((i) => i.status !== "void");
  const open = visible.reduce((s, i) => s + balanceOf(i), 0);
  return (
    <div className="space-y-6">
      <PortalTitle title="Invoices & statements" description={`Open balance ${formatCents(open)}`} actions={<Link href="/partner/invoices/statement" className={buttonClass("primary", "sm")}>Account statement</Link>} />
      {visible.length ? (
        <div className="overflow-x-auto rounded-2xl border border-border bg-surface">
          <table className="w-full min-w-[680px] text-sm">
            <thead className="border-b border-border bg-surface-2 text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th scope="col" className="px-4 py-2.5">Invoice</th>
                <th scope="col" className="px-4 py-2.5">Issued</th>
                <th scope="col" className="px-4 py-2.5">Due</th>
                <th scope="col" className="px-4 py-2.5">Status</th>
                <th scope="col" className="px-4 py-2.5 text-right">Total</th>
                <th scope="col" className="px-4 py-2.5 text-right">Balance</th>
                <th scope="col" className="px-4 py-2.5">
                  <span className="sr-only">Open</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {visible.map((i) => (
                <tr key={i.id}>
                  <td className="px-4 py-2.5">
                    <span className="font-semibold">{i.number}</span>
                    <span className="block text-xs text-muted">
                      {i.kind === "consolidated" ? "Statement" : i.kind}
                      {i.poNumber ? ` · PO ${i.poNumber}` : ""}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">{formatInTz(i.issuedAt ?? i.createdAt, tz, "date")}</td>
                  <td className="px-4 py-2.5">{i.dueAt ? formatInTz(i.dueAt, tz, "date") : "—"}</td>
                  <td className="px-4 py-2.5">
                    <StatusBadge status={i.status} />
                  </td>
                  <td className="tabular px-4 py-2.5 text-right">{formatCents(i.totalCents)}</td>
                  <td className="tabular px-4 py-2.5 text-right font-semibold">{formatCents(balanceOf(i))}</td>
                  <td className="px-4 py-2.5 text-right">
                    <form action={openPartnerInvoice}>
                      <input type="hidden" name="id" value={i.id} />
                      <button type="submit" className={buttonClass(balanceOf(i) > 0 ? "primary" : "outline", "xs")}>
                        {balanceOf(i) > 0 ? "View & pay" : "View"}
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState icon={Receipt} title="No invoices yet" description="Completed jobs are billed on a consolidated statement per your account terms." />
      )}
    </div>
  );
}
