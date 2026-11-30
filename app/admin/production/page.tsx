import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { requireStaff, can } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { getLocations, orgTimezone } from "@/lib/services/core";
import { JOB_FLOW, JOB_STATUS_LABELS, PRODUCTION_COLUMNS } from "@/lib/services/jobs";
import { productionBoard } from "@/lib/services/production";
import { PageHeader } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { addDaysToKey, startOfZonedDay, zonedDateKey } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { JobStatus } from "@/lib/db/schema";
import { ProductionBoard } from "./board";

export const metadata: Metadata = { title: "Production" };

/** Board columns; some columns also hold the adjacent "waypoint" status so no active job disappears. */
const COLUMN_STATUSES: Partial<Record<JobStatus, JobStatus[]>> = {
  checked_in: ["checked_in", "inspection_complete"],
  ready_for_pickup: ["completed", "ready_for_pickup"],
};

export default async function ProductionPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("jobs.view");
  const params = await searchParams;
  const db = await getDb();
  const scoped = await scopedLocationIds(ctx);
  const tz = await orgTimezone(db, ctx.orgId);
  const todayOnly = params.today === "1";
  const todayKey = zonedDateKey(new Date(), tz);
  const statuses = PRODUCTION_COLUMNS.flatMap((c) => COLUMN_STATUSES[c] ?? [c]);
  const all = await productionBoard(db, ctx.orgId, scoped, statuses, todayOnly ? { todayRange: { start: startOfZonedDay(todayKey, tz), end: startOfZonedDay(addDaysToKey(todayKey, 1), tz) } } : {});
  const horizon = startOfZonedDay(addDaysToKey(todayKey, 7), tz).getTime();
  const cards = all.filter((c) => c.status !== "scheduled" || !c.scheduledStart || new Date(c.scheduledStart).getTime() < horizon);
  const locs = await getLocations(db, ctx.orgId, { activeOnly: true, ids: scoped });

  return (
    <>
      <PageHeader
        title="Production"
        description={`${locs.length === 1 ? locs[0].name : scoped ? `${locs.length} locations` : "All locations"} · drag cards to the next step · refreshes every 30 seconds`}
        actions={
          <>
            <nav aria-label="Filter" className="flex rounded-lg border border-border bg-surface p-0.5">
              <Link href="/admin/production" aria-current={!todayOnly ? "page" : undefined} className={cn("rounded-md px-3 py-1.5 text-sm font-medium", !todayOnly ? "bg-surface-3 text-fg" : "text-muted hover:text-fg")}>
                Next 7 days
              </Link>
              <Link href="/admin/production?today=1" aria-current={todayOnly ? "page" : undefined} className={cn("rounded-md px-3 py-1.5 text-sm font-medium", todayOnly ? "bg-surface-3 text-fg" : "text-muted hover:text-fg")}>
                Today
              </Link>
            </nav>
            <LinkButton href="/admin/jobs" size="sm" variant="outline">
              Job list
            </LinkButton>
          </>
        }
      />
      <ProductionBoard
        columns={PRODUCTION_COLUMNS.map((c) => ({ key: c, label: JOB_STATUS_LABELS[c], statuses: COLUMN_STATUSES[c] ?? [c] }))}
        cards={cards}
        flow={JOB_FLOW}
        labels={JOB_STATUS_LABELS}
        canMove={can(ctx, "jobs.update")}
        showLocation={locs.length > 1}
      />
    </>
  );
}
