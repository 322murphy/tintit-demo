import Link from "next/link";
import { Wrench } from "lucide-react";
import { getDb } from "@/lib/db";
import { requirePartner } from "@/lib/auth/session";
import { partnerJobs } from "@/lib/services/partner";
import { JOB_STATUS_LABELS } from "@/lib/services/jobs";
import { JOB_STAGES, jobStageIndex } from "@/lib/services/portal";
import { orgTimezone } from "@/lib/services/core";
import { coverageLabel } from "@/lib/catalog/coverage";
import { formatCents } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { buttonClass } from "@/components/ui/button";
import { EmptyState, StatusBadge } from "@/components/ui/primitives";
import { PortalTitle } from "@/components/portal/shell";
import { JobProgress } from "@/components/portal/job-progress";

export const metadata = { title: "Jobs" };

export default async function PartnerJobsPage() {
  const ctx = await requirePartner();
  const db = await getDb();
  const rows = await partnerJobs(db, { orgId: ctx.orgId, fleetAccountId: ctx.fleetAccountId });
  const tz = await orgTimezone(db, ctx.orgId);
  const open = rows.filter((r) => !["delivered", "closed", "cancelled"].includes(r.j.status));
  const done = rows.filter((r) => !open.includes(r));
  return (
    <div className="space-y-6">
      <PortalTitle title="Jobs" description="Status for every unit on your account." actions={<Link href="/partner/requests/new" className={buttonClass("primary", "sm")}>New request</Link>} />
      {rows.length ? (
        <>
          <ul className="space-y-3">
            {open.map(({ j, v, f }) => (
              <li key={j.id} className="rounded-2xl border border-border bg-surface p-4">
                <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">
                      {v?.unitNumber ? `${v.unitNumber} · ` : ""}
                      {v ? [v.year, v.make, v.model].filter(Boolean).join(" ") : j.title}
                    </p>
                    <p className="text-xs text-muted">
                      {j.number}
                      {j.poNumber ? ` · PO ${j.poNumber}` : ""} · {f?.name ?? "Film TBD"}
                      {j.vlt !== null ? ` ${j.vlt}%` : ""} · {j.coverage.map(coverageLabel).join(", ")}
                    </p>
                  </div>
                  <div className="text-right">
                    <StatusBadge status={j.status} label={JOB_STATUS_LABELS[j.status]} />
                    <p className="mt-1 text-xs text-muted">{j.scheduledStart ? formatInTz(j.scheduledStart, tz, "short") : "Awaiting schedule"}</p>
                  </div>
                </div>
                <JobProgress stages={JOB_STAGES} index={jobStageIndex(j.status)} compact />
              </li>
            ))}
          </ul>
          {done.length ? (
            <div className="overflow-x-auto rounded-2xl border border-border bg-surface">
              <table className="w-full min-w-[560px] text-sm">
                <caption className="border-b border-border px-4 py-2.5 text-left text-xs font-bold uppercase tracking-[0.14em]">Completed & closed</caption>
                <thead className="bg-surface-2 text-left text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th scope="col" className="px-4 py-2">Job</th>
                    <th scope="col" className="px-4 py-2">Vehicle</th>
                    <th scope="col" className="px-4 py-2">Status</th>
                    <th scope="col" className="px-4 py-2 text-right">Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {done.map(({ j, v }) => (
                    <tr key={j.id}>
                      <td className="px-4 py-2 font-mono text-xs">{j.number}</td>
                      <td className="px-4 py-2">{v ? [v.unitNumber, v.year, v.make, v.model].filter(Boolean).join(" ") : j.title}</td>
                      <td className="px-4 py-2">
                        <StatusBadge status={j.status} label={JOB_STATUS_LABELS[j.status]} />
                      </td>
                      <td className="tabular px-4 py-2 text-right">{formatCents(j.priceTotalCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      ) : (
        <EmptyState icon={Wrench} title="No jobs yet" description="Submit an install request and each vehicle shows up here." action={<Link href="/partner/requests/new" className={buttonClass("primary", "sm")}>New request</Link>} />
      )}
    </div>
  );
}
