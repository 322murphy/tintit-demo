import Link from "next/link";
import { ClipboardPlus } from "lucide-react";
import { getDb } from "@/lib/db";
import { requirePartner } from "@/lib/auth/session";
import { partnerDashboard } from "@/lib/services/partner";
import { balanceOf } from "@/lib/services/billing";
import { JOB_STATUS_LABELS } from "@/lib/services/jobs";
import { orgTimezone } from "@/lib/services/core";
import { formatCents } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { buttonClass } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/primitives";
import { PortalTitle } from "@/components/portal/shell";
import { PortalCard } from "@/components/portal/open-doc";
import { openPartnerInvoice } from "./actions";

export default async function PartnerDashboard() {
  const ctx = await requirePartner();
  const db = await getDb();
  const d = await partnerDashboard(db, { orgId: ctx.orgId, fleetAccountId: ctx.fleetAccountId });
  const tz = await orgTimezone(db, ctx.orgId);
  const a = d.account;
  const usedPct = a.creditLimitCents > 0 ? Math.min(100, Math.round((d.openBalanceCents / a.creditLimitCents) * 100)) : 0;
  const openJobs = d.jobsByStatus.reduce((s, r) => s + r.n, 0);

  return (
    <div className="space-y-6">
      <PortalTitle
        title={a.name}
        description={`${a.type === "dealership" ? "Dealership" : "Fleet"} account · Net ${a.paymentTermsDays} terms${a.discountBps ? ` · ${a.discountBps / 100}% account pricing` : ""}${a.poRequired ? " · PO required" : ""}`}
        actions={
          <Link href="/partner/requests/new" className={buttonClass("primary", "md")}>
            <ClipboardPlus className="size-4" aria-hidden /> New install request
          </Link>
        }
      />
      {a.status !== "active" ? <p className="rounded-xl bg-warning-bg px-4 py-3 text-sm text-warning">This account is {a.status.replace("_", " ")}. New requests are paused — please contact the shop.</p> : null}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl bg-[#121214] p-5 text-white sm:col-span-1">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/60">Open balance</p>
          <p className="tabular mt-1 font-display text-3xl font-bold">{formatCents(d.openBalanceCents)}</p>
          {a.creditLimitCents > 0 ? (
            <>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/15" role="meter" aria-valuenow={usedPct} aria-valuemin={0} aria-valuemax={100} aria-label="Credit used">
                <div className={`h-full rounded-full ${usedPct >= 90 ? "bg-red-400" : "bg-[#f5c400]"}`} style={{ width: `${usedPct}%` }} />
              </div>
              <p className="mt-1.5 text-xs text-white/60">
                {usedPct}% of {formatCents(a.creditLimitCents)} credit limit
              </p>
            </>
          ) : null}
          {d.overdueCount ? <p className="mt-2 text-xs font-semibold text-red-300">{d.overdueCount} invoice(s) past due</p> : null}
        </div>
        <Link href="/partner/vehicles" className="rounded-2xl border border-border bg-surface p-5 hover:border-border-strong">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-muted">Vehicles on file</p>
          <p className="tabular mt-1 font-display text-3xl font-bold">{d.vehicleCount}</p>
        </Link>
        <Link href="/partner/jobs" className="rounded-2xl border border-border bg-surface p-5 hover:border-border-strong">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-muted">Open jobs</p>
          <p className="tabular mt-1 font-display text-3xl font-bold">{openJobs}</p>
        </Link>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <PortalCard title="Open jobs by status">
          {d.jobsByStatus.length ? (
            <ul className="space-y-2">
              {d.jobsByStatus.map((r) => (
                <li key={r.status} className="flex items-center justify-between text-sm">
                  <StatusBadge status={r.status} label={JOB_STATUS_LABELS[r.status]} />
                  <span className="tabular font-semibold">{r.n}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No open jobs. Submit a request to get vehicles on the schedule.</p>
          )}
        </PortalCard>
        <PortalCard title="Recent invoices" action={<Link href="/partner/invoices" className="text-xs font-semibold text-muted hover:text-fg">All</Link>}>
          {d.recentInvoices.length ? (
            <ul className="divide-y divide-border">
              {d.recentInvoices.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3 py-2.5 text-sm first:pt-0 last:pb-0">
                  <div>
                    <p className="font-semibold">{i.number}</p>
                    <p className="text-xs text-muted">
                      {formatInTz(i.issuedAt ?? i.createdAt, tz, "date")}
                      {i.dueAt ? ` · due ${formatInTz(i.dueAt, tz, "date")}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={i.status} />
                    <span className="tabular">{formatCents(balanceOf(i) || i.totalCents)}</span>
                    <form action={openPartnerInvoice}>
                      <input type="hidden" name="id" value={i.id} />
                      <button type="submit" className={buttonClass("outline", "xs")}>
                        Open
                      </button>
                    </form>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No invoices yet. Completed work is billed on a consolidated statement.</p>
          )}
        </PortalCard>
      </div>
    </div>
  );
}
