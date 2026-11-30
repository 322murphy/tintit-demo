import Link from "next/link";
import { ArrowRight, CalendarDays, FileText, Receipt, ShieldCheck, Sparkles } from "lucide-react";
import { getDb } from "@/lib/db";
import { requireCustomer } from "@/lib/auth/session";
import { JOB_STAGES, jobStageIndex, portalDashboard } from "@/lib/services/portal";
import { orgTimezone } from "@/lib/services/core";
import { balanceOf } from "@/lib/services/billing";
import { formatCents } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { vehicleLabel } from "@/lib/utils";
import { buttonClass } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/primitives";
import { JobProgress } from "@/components/portal/job-progress";
import { OpenDoc, PortalCard } from "@/components/portal/open-doc";

export default async function PortalHome() {
  const ctx = await requireCustomer();
  const db = await getDb();
  const d = await portalDashboard(db, ctx.orgId, ctx.customerId);
  const tz = await orgTimezone(db, ctx.orgId);
  const firstName = ctx.name.split(" ")[0];
  const dueTotal = d.dueInvoices.reduce((s, i) => s + balanceOf(i), 0);

  return (
    <div className="space-y-6">
      <div className="overflow-hidden rounded-2xl bg-[#121214] p-6 text-white sm:p-8">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#f5c400]">Welcome back</p>
        <h1 className="mt-1 font-display text-4xl font-bold uppercase leading-none">Hi, {firstName}</h1>
        <div className="mt-6 grid grid-cols-3 gap-3 text-sm">
          <Stat icon={CalendarDays} label="Upcoming" value={String(d.upcoming.length)} />
          <Stat icon={FileText} label="To approve" value={String(d.openEstimates.length)} />
          <Stat icon={Receipt} label="Balance due" value={formatCents(dueTotal)} />
        </div>
      </div>

      {d.dueInvoices.length ? (
        <PortalCard title="Balance due">
          <ul className="divide-y divide-border">
            {d.dueInvoices.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div>
                  <p className="font-semibold">
                    {i.kind === "deposit" ? "Deposit" : "Invoice"} {i.number}
                  </p>
                  <p className="text-xs text-muted">{i.dueAt ? `Due ${formatInTz(i.dueAt, tz, "date")}` : "Due on receipt"}</p>
                </div>
                <div className="flex items-center gap-3">
                  <StatusBadge status={i.status} />
                  <span className="tabular font-semibold">{formatCents(balanceOf(i))}</span>
                  <OpenDoc kind="invoice" id={i.id} variant="primary">
                    Pay
                  </OpenDoc>
                </div>
              </li>
            ))}
          </ul>
        </PortalCard>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <PortalCard title="Upcoming appointments" action={<Link href="/portal/appointments" className="text-xs font-semibold text-muted hover:text-fg">All</Link>}>
          {d.upcoming.length ? (
            <ul className="space-y-3">
              {d.upcoming.map(({ a, l }) => (
                <li key={a.id} className="flex items-center justify-between gap-3 rounded-xl bg-surface-2 p-3">
                  <div className="min-w-0">
                    <p className="font-semibold">{formatInTz(a.startsAt, l.timezone, "weekday")}</p>
                    <p className="truncate text-xs text-muted">
                      {formatInTz(a.startsAt, l.timezone, "time")} · {l.name} · {a.title}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <StatusBadge status={a.status} />
                    <OpenDoc kind="booking" id={a.id}>
                      Manage
                    </OpenDoc>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty text="No upcoming appointments." action={<Link href="/book" className={buttonClass("outline", "sm")}>Book a time</Link>} />
          )}
        </PortalCard>

        <PortalCard title="Estimates awaiting approval" action={<Link href="/portal/estimates" className="text-xs font-semibold text-muted hover:text-fg">All</Link>}>
          {d.openEstimates.length ? (
            <ul className="space-y-3">
              {d.openEstimates.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 rounded-xl bg-surface-2 p-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{e.title}</p>
                    <p className="text-xs text-muted">
                      {e.number} · from {formatCents(e.totalCents)}
                      {e.validUntil ? ` · valid until ${formatInTz(e.validUntil, tz, "date")}` : ""}
                    </p>
                  </div>
                  <OpenDoc kind="estimate" id={e.id} variant="primary">
                    Review
                  </OpenDoc>
                </li>
              ))}
            </ul>
          ) : (
            <Empty text="Nothing waiting for you." action={<Link href="/quote" className={buttonClass("outline", "sm")}>Get a new quote</Link>} />
          )}
        </PortalCard>
      </div>

      <PortalCard title="Jobs in progress">
        {d.activeJobs.length ? (
          <ul className="space-y-5">
            {d.activeJobs.map(({ j, v }) => (
              <li key={j.id}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold">{v ? vehicleLabel(v) : j.title}</p>
                    <p className="text-xs text-muted">
                      {j.number}
                      {j.scheduledStart ? ` · ${formatInTz(j.scheduledStart, tz, "short")}` : ""}
                    </p>
                  </div>
                  <Link href={`/portal/jobs/${j.id}`} className="inline-flex items-center gap-1 text-sm font-semibold hover:underline">
                    Details <ArrowRight className="size-3.5" aria-hidden />
                  </Link>
                </div>
                <JobProgress stages={JOB_STAGES} index={jobStageIndex(j.status)} compact />
              </li>
            ))}
          </ul>
        ) : (
          <Empty text="No active jobs right now." />
        )}
      </PortalCard>

      <PortalCard title="Warranties" action={<Link href="/portal/warranties" className="text-xs font-semibold text-muted hover:text-fg">All</Link>}>
        {d.warranties.length ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {d.warranties.map(({ w, v }) => (
              <li key={w.id} className="flex items-center justify-between gap-3 rounded-xl border border-border p-3">
                <div className="flex min-w-0 items-center gap-3">
                  <ShieldCheck className="size-5 shrink-0 text-[#c9a400]" aria-hidden />
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{v ? vehicleLabel(v) : w.productSeries}</p>
                    <p className="text-xs text-muted">{w.number}</p>
                  </div>
                </div>
                <OpenDoc kind="warranty" id={w.id}>
                  Certificate
                </OpenDoc>
              </li>
            ))}
          </ul>
        ) : (
          <Empty text="Warranties appear here after your install is complete." />
        )}
      </PortalCard>

      <Link href="/quote" className="flex items-center justify-between gap-3 rounded-2xl border border-dashed border-border-strong p-5 hover:bg-surface">
        <span className="flex items-center gap-3">
          <Sparkles className="size-5 text-[#c9a400]" aria-hidden />
          <span>
            <span className="block font-semibold">Tinting another vehicle?</span>
            <span className="text-sm text-muted">Get an instant price in about two minutes.</span>
          </span>
        </span>
        <ArrowRight className="size-5" aria-hidden />
      </Link>
    </div>
  );
}

function Stat({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string }) {
  return (
    <div className="rounded-xl bg-white/[0.06] p-3">
      <Icon className="size-4 text-[#f5c400]" />
      <p className="tabular mt-2 font-display text-2xl font-bold leading-none">{value}</p>
      <p className="mt-1 text-xs text-white/60">{label}</p>
    </div>
  );
}

function Empty({ text, action }: { text: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed border-border-strong p-4 text-sm text-muted">
      {text}
      {action}
    </div>
  );
}
