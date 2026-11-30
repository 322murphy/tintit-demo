import Link from "next/link";
import { FileText } from "lucide-react";
import { getDb } from "@/lib/db";
import { requireCustomer } from "@/lib/auth/session";
import { customerEstimates } from "@/lib/services/portal";
import { estimateIsExpired } from "@/lib/services/estimates";
import { orgTimezone } from "@/lib/services/core";
import { formatCents } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { vehicleLabel } from "@/lib/utils";
import { buttonClass } from "@/components/ui/button";
import { EmptyState, StatusBadge } from "@/components/ui/primitives";
import { PortalTitle } from "@/components/portal/shell";
import { OpenDoc } from "@/components/portal/open-doc";

export const metadata = { title: "Estimates" };

export default async function EstimatesPage() {
  const ctx = await requireCustomer();
  const db = await getDb();
  const rows = await customerEstimates(db, ctx.orgId, ctx.customerId);
  const tz = await orgTimezone(db, ctx.orgId);
  return (
    <div>
      <PortalTitle title="Estimates" description="Review options, approve and book online." actions={<Link href="/quote" className={buttonClass("primary", "sm")}>New quote</Link>} />
      {rows.length ? (
        <ul className="space-y-3">
          {rows.map(({ e, v }) => {
            const expired = estimateIsExpired(e);
            const status = e.requiresReview ? "pending" : expired ? "expired" : e.status;
            const actionable = !expired && !e.requiresReview && ["sent", "viewed", "draft"].includes(e.status);
            return (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="truncate font-semibold">{v ? vehicleLabel(v) : e.title}</p>
                    <StatusBadge status={status} label={e.requiresReview ? "Being priced" : undefined} />
                  </div>
                  <p className="mt-0.5 text-xs text-muted">
                    {e.number} · {formatInTz(e.createdAt, tz, "date")}
                    {e.totalCents ? ` · ${e.status === "accepted" || e.status === "converted" ? "" : "from "}${formatCents(e.totalCents)}` : ""}
                  </p>
                </div>
                <OpenDoc kind="estimate" id={e.id} variant={actionable ? "primary" : "outline"}>
                  {actionable ? "Review & approve" : "View"}
                </OpenDoc>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState icon={FileText} title="No estimates yet" description="Get an instant quote and it will show up here." action={<Link href="/quote" className={buttonClass("primary", "sm")}>Get a quote</Link>} />
      )}
    </div>
  );
}
