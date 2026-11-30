import { Receipt } from "lucide-react";
import { getDb } from "@/lib/db";
import { requireCustomer } from "@/lib/auth/session";
import { customerInvoices } from "@/lib/services/portal";
import { balanceOf } from "@/lib/services/billing";
import { orgTimezone } from "@/lib/services/core";
import { formatCents } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { EmptyState, StatusBadge } from "@/components/ui/primitives";
import { PortalTitle } from "@/components/portal/shell";
import { OpenDoc } from "@/components/portal/open-doc";

export const metadata = { title: "Invoices" };

export default async function InvoicesPage() {
  const ctx = await requireCustomer();
  const db = await getDb();
  const rows = await customerInvoices(db, ctx.orgId, ctx.customerId);
  const tz = await orgTimezone(db, ctx.orgId);
  return (
    <div>
      <PortalTitle title="Invoices & receipts" description="Pay securely online and keep your receipts." />
      {rows.length ? (
        <ul className="space-y-3">
          {rows.map((i) => {
            const bal = balanceOf(i);
            const payable = bal > 0 && !["void", "refunded"].includes(i.status);
            return (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="font-semibold">
                      {i.kind === "deposit" ? "Deposit" : i.kind === "consolidated" ? "Statement" : "Invoice"} {i.number}
                    </p>
                    <StatusBadge status={i.status} />
                  </div>
                  <p className="mt-0.5 text-xs text-muted">
                    {formatInTz(i.issuedAt ?? i.createdAt, tz, "date")} · Total {formatCents(i.totalCents)}
                    {payable ? ` · Balance ${formatCents(bal)}` : ""}
                  </p>
                </div>
                <OpenDoc kind="invoice" id={i.id} variant={payable ? "primary" : "outline"}>
                  {payable ? `Pay ${formatCents(bal)}` : i.status === "paid" ? "Receipt" : "View"}
                </OpenDoc>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState icon={Receipt} title="No invoices yet" description="Deposits, invoices and receipts will appear here." />
      )}
    </div>
  );
}
