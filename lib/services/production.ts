import { and, asc, desc, eq, gte, inArray, lt, or, sql, type SQL } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import { customers, filmProducts, jobAssignments, jobStatusHistory, jobs, locations, properties, users, vehicles, type JobStatus } from "@/lib/db/schema";
import { customerName, initials, vehicleLabel } from "@/lib/utils";

/** Statuses where the vehicle/project is physically being worked on. */
export const SHOP_STATUSES: JobStatus[] = ["checked_in", "inspection_complete", "ready_for_production", "tint_removal", "preparation", "installation", "quality_inspection", "correction_required"];

/** Steps an installer may move a job through from the installer app. */
export const INSTALLER_STEPS: Partial<Record<JobStatus, JobStatus[]>> = {
  inspection_complete: ["ready_for_production"],
  ready_for_production: ["tint_removal", "preparation", "installation"],
  tint_removal: ["preparation", "installation"],
  preparation: ["installation"],
  installation: ["quality_inspection"],
  correction_required: ["installation"],
};

export type BoardCard = Awaited<ReturnType<typeof jobCards>>[number];

/** Job cards with the display fields used by the production board and installer app. */
export async function jobCards(db: DbOrTx, orgId: string, where: SQL[], opts: { limit?: number } = {}) {
  const rows = await db
    .select({
      j: jobs,
      c: { firstName: customers.firstName, lastName: customers.lastName, companyName: customers.companyName },
      v: { year: vehicles.year, make: vehicles.make, model: vehicles.model, trim: vehicles.trim, color: vehicles.color },
      p: { name: properties.name },
      film: { name: filmProducts.name },
      loc: { name: locations.name, timezone: locations.timezone },
      stageSince: sql<Date | null>`(select max(${jobStatusHistory.createdAt}) from ${jobStatusHistory} where ${jobStatusHistory.jobId} = ${jobs.id})`.mapWith((v) => (v ? new Date(v) : null)),
    })
    .from(jobs)
    .innerJoin(customers, eq(customers.id, jobs.customerId))
    .innerJoin(locations, eq(locations.id, jobs.locationId))
    .leftJoin(vehicles, eq(vehicles.id, jobs.vehicleId))
    .leftJoin(properties, eq(properties.id, jobs.propertyId))
    .leftJoin(filmProducts, eq(filmProducts.id, jobs.filmProductId))
    .where(and(eq(jobs.orgId, orgId), ...where))
    .orderBy(asc(jobs.scheduledStart), asc(jobs.createdAt))
    .limit(opts.limit ?? 300);
  const ids = rows.map((r) => r.j.id);
  const crew = ids.length
    ? await db
        .select({ jobId: jobAssignments.jobId, userId: jobAssignments.userId, role: jobAssignments.role, name: users.name })
        .from(jobAssignments)
        .innerJoin(users, eq(users.id, jobAssignments.userId))
        .where(inArray(jobAssignments.jobId, ids))
    : [];
  return rows.map((r) => {
    const mine = crew.filter((c) => c.jobId === r.j.id);
    const lead = mine.find((c) => c.role === "lead") ?? mine[0] ?? null;
    return {
      id: r.j.id,
      number: r.j.number,
      status: r.j.status,
      kind: r.j.kind,
      priority: r.j.priority,
      title: r.j.title,
      locationId: r.j.locationId,
      locationName: r.loc.name,
      timezone: r.loc.timezone,
      customerId: r.j.customerId,
      customer: customerName(r.c),
      subject: r.v?.make ? vehicleLabel(r.v) : r.p?.name ?? r.j.title,
      vehicleColor: r.v?.color ?? null,
      film: r.film?.name ?? null,
      vlt: r.j.vlt,
      coverage: r.j.coverage,
      scheduledStart: r.j.scheduledStart?.toISOString() ?? null,
      scheduledEnd: r.j.scheduledEnd?.toISOString() ?? null,
      stageSince: (r.stageSince ?? r.j.updatedAt).toISOString(),
      leadName: lead?.name ?? null,
      leadInitials: lead ? initials(lead.name) : null,
      crew: mine.map((c) => ({ userId: c.userId, name: c.name, role: c.role })),
    };
  });
}

/** Active production jobs, optionally limited to work scheduled for today or already in the shop. */
export async function productionBoard(db: DbOrTx, orgId: string, locationIds: string[] | null, columns: JobStatus[], opts: { todayRange?: { start: Date; end: Date } } = {}) {
  const where: SQL[] = [inArray(jobs.status, columns)];
  if (locationIds) where.push(inArray(jobs.locationId, locationIds.length ? locationIds : ["00000000-0000-0000-0000-000000000000"]));
  if (opts.todayRange) {
    where.push(or(and(gte(jobs.scheduledStart, opts.todayRange.start), lt(jobs.scheduledStart, opts.todayRange.end)), inArray(jobs.status, [...SHOP_STATUSES, "ready_for_pickup"]))!);
  }
  return jobCards(db, orgId, where);
}

/** Jobs assigned to a user (any status in `statuses`). */
export async function assignedJobIds(db: DbOrTx, userId: string) {
  const rows = await db.select({ jobId: jobAssignments.jobId }).from(jobAssignments).where(eq(jobAssignments.userId, userId));
  return rows.map((r) => r.jobId);
}

export async function latestStageChange(db: DbOrTx, jobId: string) {
  const [row] = await db.select().from(jobStatusHistory).where(eq(jobStatusHistory.jobId, jobId)).orderBy(desc(jobStatusHistory.createdAt)).limit(1);
  return row ?? null;
}

export function durationLabel(ms: number) {
  const mins = Math.max(0, Math.floor(ms / 60000));
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `${h}h ${mins % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}
