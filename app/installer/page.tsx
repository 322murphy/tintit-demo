import type { Metadata } from "next";
import Link from "next/link";
import { and, eq, exists, gte, inArray, isNull, lt, notExists, or, sql } from "drizzle-orm";
import { ChevronRight, Timer } from "lucide-react";
import { getDb } from "@/lib/db";
import { jobAssignments, jobs, timeEntries } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { orgTimezone } from "@/lib/services/core";
import { JOB_STATUS_LABELS } from "@/lib/services/jobs";
import { SHOP_STATUSES, jobCards, type BoardCard } from "@/lib/services/production";
import { StatusBadge } from "@/components/ui/primitives";
import { ElapsedClock } from "@/components/ops/misc";
import { addDaysToKey, formatInTz, startOfZonedDay, zonedDateKey, zonedParts } from "@/lib/dates";
import { coverageLabel } from "@/lib/catalog/coverage";
import { cn } from "@/lib/utils";
import { ClaimButton } from "./widgets";

export const metadata: Metadata = { title: "Today" };

function JobTile({ card, claim }: { card: BoardCard; claim?: boolean }) {
  const correction = card.status === "correction_required";
  return (
    <li className={cn("overflow-hidden rounded-2xl border-2 bg-surface", correction ? "border-danger" : card.priority === "rush" ? "border-warning" : "border-border")}>
      <Link href={`/installer/jobs/${card.id}`} className="flex min-h-28 items-stretch gap-4 p-4 hover:bg-surface-2 focus-visible:bg-surface-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-base font-bold">{card.number}</span>
            <StatusBadge status={card.status} label={JOB_STATUS_LABELS[card.status]} />
            {card.priority === "rush" ? <span className="rounded-full bg-danger px-2 py-0.5 text-xs font-bold text-white">RUSH</span> : null}
          </div>
          <p className="mt-1 truncate text-xl font-semibold">{card.subject}</p>
          <p className="truncate text-sm text-muted">
            {card.customer}
            {card.vehicleColor ? ` · ${card.vehicleColor}` : ""}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {card.film || card.vlt ? <span className="rounded-lg bg-brand px-2.5 py-1 text-sm font-extrabold text-brand-ink">{[card.film, card.vlt ? `${card.vlt}%` : null].filter(Boolean).join(" · ")}</span> : null}
            {card.coverage.slice(0, 4).map((c) => (
              <span key={c} className="rounded-md bg-surface-3 px-2 py-0.5 text-xs font-medium">
                {coverageLabel(c)}
              </span>
            ))}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end justify-between text-right">
          <span className="text-sm font-semibold">{card.scheduledStart ? formatInTz(card.scheduledStart, card.timezone, "time") : "—"}</span>
          <ChevronRight className="size-7 text-faint" aria-hidden />
        </div>
      </Link>
      {claim ? (
        <div className="border-t border-border px-4 py-3">
          <ClaimButton jobId={card.id} />
        </div>
      ) : null}
    </li>
  );
}

export default async function InstallerHome() {
  const ctx = await requireStaff("jobs.view");
  const db = await getDb();
  const tz = await orgTimezone(db, ctx.orgId);
  const today = zonedDateKey(new Date(), tz);
  const dayStart = startOfZonedDay(today, tz);
  const dayEnd = startOfZonedDay(addDaysToKey(today, 1), tz);
  const weekEnd = startOfZonedDay(addDaysToKey(today, 8), tz);
  const mine = exists(db.select({ x: sql`1` }).from(jobAssignments).where(and(eq(jobAssignments.jobId, jobs.id), eq(jobAssignments.userId, ctx.userId))));
  const nobody = notExists(db.select({ x: sql`1` }).from(jobAssignments).where(eq(jobAssignments.jobId, jobs.id)));
  const locs = ctx.locationIds ? inArray(jobs.locationId, ctx.locationIds.length ? ctx.locationIds : ["00000000-0000-0000-0000-000000000000"]) : undefined;
  const todayWork = or(inArray(jobs.status, SHOP_STATUSES), and(inArray(jobs.status, ["pending", "awaiting_deposit", "scheduled"]), gte(jobs.scheduledStart, dayStart), lt(jobs.scheduledStart, dayEnd)))!;

  const [myToday, unassigned, upcoming, [open]] = await Promise.all([
    jobCards(db, ctx.orgId, [mine, todayWork, ...(locs ? [locs] : [])]),
    jobCards(db, ctx.orgId, [nobody, todayWork, ...(locs ? [locs] : [])]),
    jobCards(db, ctx.orgId, [mine, inArray(jobs.status, ["pending", "awaiting_deposit", "scheduled"]), gte(jobs.scheduledStart, dayEnd), lt(jobs.scheduledStart, weekEnd)]),
    db.select({ t: timeEntries, number: jobs.number }).from(timeEntries).leftJoin(jobs, eq(jobs.id, timeEntries.jobId)).where(and(eq(timeEntries.userId, ctx.userId), isNull(timeEntries.endedAt))).limit(1),
  ]);
  const canClaim = can(ctx, "jobs.update");

  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm font-medium uppercase tracking-wider text-muted">{formatInTz(new Date(), tz, "weekday")}</p>
        <h1 className="font-display text-4xl font-bold">Good {zonedParts(new Date(), tz).hour < 12 ? "morning" : zonedParts(new Date(), tz).hour < 17 ? "afternoon" : "evening"}, {ctx.name.split(" ")[0]}</h1>
      </div>

      {open?.t.jobId ? (
        <Link href={`/installer/jobs/${open.t.jobId}`} className="flex min-h-16 items-center justify-between gap-3 rounded-2xl border-2 border-success bg-success-bg px-5 py-3 text-success">
          <span className="flex items-center gap-2 text-base font-semibold">
            <Timer className="size-6" aria-hidden /> Timer running on {open.number}
          </span>
          <ElapsedClock runningSince={open.t.startedAt.toISOString()} className="font-mono text-2xl font-bold" />
        </Link>
      ) : null}

      <section aria-labelledby="today-h">
        <h2 id="today-h" className="mb-3 flex items-center gap-2 text-xl font-bold">
          My jobs today <span className="rounded-full bg-surface-3 px-2.5 py-0.5 text-sm">{myToday.length}</span>
        </h2>
        {myToday.length === 0 ? (
          <p className="rounded-2xl border-2 border-dashed border-border px-5 py-10 text-center text-base text-muted">No jobs assigned to you today. Claim one below or check with your manager.</p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {myToday.map((c) => (
              <JobTile key={c.id} card={c} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="unassigned-h">
        <h2 id="unassigned-h" className="mb-3 flex items-center gap-2 text-xl font-bold">
          Unassigned at my location <span className="rounded-full bg-surface-3 px-2.5 py-0.5 text-sm">{unassigned.length}</span>
        </h2>
        {unassigned.length === 0 ? (
          <p className="rounded-2xl border-2 border-dashed border-border px-5 py-8 text-center text-base text-muted">Every job today has a crew.</p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {unassigned.map((c) => (
              <JobTile key={c.id} card={c} claim={canClaim} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="week-h">
        <h2 id="week-h" className="mb-3 flex items-center gap-2 text-xl font-bold">
          My next 7 days <span className="rounded-full bg-surface-3 px-2.5 py-0.5 text-sm">{upcoming.length}</span>
        </h2>
        {upcoming.length === 0 ? (
          <p className="rounded-2xl border-2 border-dashed border-border px-5 py-8 text-center text-base text-muted">Nothing scheduled for you this week yet.</p>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-2xl border-2 border-border bg-surface">
            {upcoming.map((c) => (
              <li key={c.id}>
                <Link href={`/installer/jobs/${c.id}`} className="flex min-h-16 items-center justify-between gap-3 px-4 py-3 hover:bg-surface-2">
                  <div className="min-w-0">
                    <p className="truncate text-base font-semibold">{c.subject}</p>
                    <p className="truncate text-sm text-muted">
                      {c.number} · {[c.film, c.vlt ? `${c.vlt}%` : null].filter(Boolean).join(" ")}
                    </p>
                  </div>
                  <span className="shrink-0 text-right text-sm font-semibold">{c.scheduledStart ? formatInTz(c.scheduledStart, c.timezone, "short") : "—"}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
