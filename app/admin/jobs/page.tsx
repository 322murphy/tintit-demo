import type { Metadata } from "next";
import { and, desc, eq, exists, gte, ilike, inArray, lt, or, sql, type SQL } from "drizzle-orm";
import { Kanban } from "lucide-react";
import { getDb } from "@/lib/db";
import { customers, jobAssignments, jobs, locations, properties, users, vehicles, type JobStatus } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { getLocations, orgTimezone } from "@/lib/services/core";
import { JOB_STATUS_LABELS } from "@/lib/services/jobs";
import { DataTable, EmptyState, FilterBar, FilterSelect, PageHeader, Pagination, StatusBadge, Tabs, Badge, pageParam, strParam, withParams } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { formatCents } from "@/lib/money";
import { addDaysToKey, formatInTz, startOfZonedDay } from "@/lib/dates";
import { customerName, initials, vehicleLabel } from "@/lib/utils";

export const metadata: Metadata = { title: "Jobs" };
const PAGE_SIZE = 25;

const GROUPS: { key: string; label: string; statuses: JobStatus[] }[] = [
  { key: "active", label: "Active", statuses: ["pending", "awaiting_deposit", "scheduled", "checked_in", "inspection_complete", "ready_for_production", "tint_removal", "preparation", "installation", "quality_inspection", "correction_required", "completed", "ready_for_pickup"] },
  { key: "scheduled", label: "Upcoming", statuses: ["pending", "awaiting_deposit", "scheduled"] },
  { key: "production", label: "In production", statuses: ["checked_in", "inspection_complete", "ready_for_production", "tint_removal", "preparation", "installation"] },
  { key: "qc", label: "QC & corrections", statuses: ["quality_inspection", "correction_required"] },
  { key: "ready", label: "Ready / pickup", statuses: ["completed", "ready_for_pickup"] },
  { key: "done", label: "Delivered", statuses: ["delivered", "closed"] },
  { key: "cancelled", label: "Cancelled", statuses: ["cancelled"] },
  { key: "all", label: "All", statuses: [] },
];

export default async function JobsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("jobs.view");
  const params = await searchParams;
  const db = await getDb();
  const page = pageParam(params.page);
  const q = strParam(params.q);
  const group = GROUPS.find((g) => g.key === strParam(params.group)) ?? GROUPS[0];
  const status = strParam(params.status) as JobStatus | undefined;
  const kind = strParam(params.kind);
  const tech = strParam(params.tech);
  const locFilter = strParam(params.location);
  const from = strParam(params.from);
  const to = strParam(params.to);
  const scoped = await scopedLocationIds(ctx);
  const tz = await orgTimezone(db, ctx.orgId);
  const showPrice = can(ctx, "invoices.view") || can(ctx, "estimates.view");

  const base: SQL[] = [eq(jobs.orgId, ctx.orgId)];
  if (scoped) base.push(inArray(jobs.locationId, scoped.length ? scoped : ["00000000-0000-0000-0000-000000000000"]));
  if (locFilter && (!scoped || scoped.includes(locFilter))) base.push(eq(jobs.locationId, locFilter));
  if (kind) base.push(eq(jobs.kind, kind as never));
  if (tech) base.push(exists(db.select({ x: sql`1` }).from(jobAssignments).where(and(eq(jobAssignments.jobId, jobs.id), eq(jobAssignments.userId, tech)))));
  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) base.push(gte(jobs.scheduledStart, startOfZonedDay(from, tz)));
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) base.push(lt(jobs.scheduledStart, startOfZonedDay(addDaysToKey(to, 1), tz)));
  if (q) {
    const like = `%${q}%`;
    base.push(
      or(
        ilike(jobs.number, like),
        ilike(jobs.title, like),
        ilike(customers.firstName, like),
        ilike(customers.lastName, like),
        ilike(customers.companyName, like),
        sql`(${customers.firstName} || ' ' || ${customers.lastName}) ilike ${like}`,
        ilike(vehicles.make, like),
        ilike(vehicles.model, like),
        ilike(vehicles.vin, like),
        ilike(vehicles.plate, like),
        ilike(properties.name, like),
      )!,
    );
  }
  const where = [...base];
  if (status) where.push(eq(jobs.status, status));
  else if (group.statuses.length) where.push(inArray(jobs.status, group.statuses));

  const fromJoin = () =>
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(jobs)
      .innerJoin(customers, eq(customers.id, jobs.customerId))
      .leftJoin(vehicles, eq(vehicles.id, jobs.vehicleId))
      .leftJoin(properties, eq(properties.id, jobs.propertyId));
  const [{ total }] = await fromJoin().where(and(...where));
  const counts = await db
    .select({ status: jobs.status, n: sql<number>`count(*)::int` })
    .from(jobs)
    .innerJoin(customers, eq(customers.id, jobs.customerId))
    .leftJoin(vehicles, eq(vehicles.id, jobs.vehicleId))
    .leftJoin(properties, eq(properties.id, jobs.propertyId))
    .where(and(...base))
    .groupBy(jobs.status);
  const countFor = (g: (typeof GROUPS)[number]) => counts.filter((c) => !g.statuses.length || g.statuses.includes(c.status)).reduce((s, c) => s + c.n, 0);

  const rows = await db
    .select({ j: jobs, c: customers, v: vehicles, p: properties, loc: locations.name })
    .from(jobs)
    .innerJoin(customers, eq(customers.id, jobs.customerId))
    .innerJoin(locations, eq(locations.id, jobs.locationId))
    .leftJoin(vehicles, eq(vehicles.id, jobs.vehicleId))
    .leftJoin(properties, eq(properties.id, jobs.propertyId))
    .where(and(...where))
    .orderBy(sql`${jobs.scheduledStart} desc nulls last`, desc(jobs.createdAt))
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE);
  const ids = rows.map((r) => r.j.id);
  const crew = ids.length ? await db.select({ jobId: jobAssignments.jobId, role: jobAssignments.role, name: users.name }).from(jobAssignments).innerJoin(users, eq(users.id, jobAssignments.userId)).where(inArray(jobAssignments.jobId, ids)) : [];

  const locs = await getLocations(db, ctx.orgId, { activeOnly: true, ids: ctx.locationIds });
  const techList = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(and(eq(users.orgId, ctx.orgId), eq(users.kind, "staff"), eq(users.isActive, true), inArray(users.roleKey, ["installer", "manager", "owner"])));

  const groupHref = (key: string) => withParams("/admin/jobs", { group: key, page: undefined, status: undefined }, params);

  return (
    <>
      <PageHeader
        title="Jobs"
        description="Every installation from booking through delivery — check-in, production, quality control and handover."
        actions={
          <LinkButton href="/admin/production" size="sm" variant="outline">
            <Kanban className="size-4" aria-hidden /> Production board
          </LinkButton>
        }
      />
      <Tabs tabs={GROUPS.map((g) => ({ key: g.key, label: g.label, href: groupHref(g.key), count: countFor(g) }))} active={status ? "" : group.key} />
      <FilterBar path="/admin/jobs" params={params} searchPlaceholder="Job #, customer, vehicle, VIN, plate…">
        {group.key !== "active" ? <input type="hidden" name="group" value={group.key} /> : null}
        <FilterSelect name="status" label="Status" value={status} options={Object.entries(JOB_STATUS_LABELS).map(([value, label]) => ({ value, label }))} />
        {locs.length > 1 ? <FilterSelect name="location" label="Location" value={locFilter} options={locs.map((l) => ({ value: l.id, label: l.name }))} /> : null}
        <FilterSelect name="tech" label="Technician" value={tech} options={techList.map((t) => ({ value: t.id, label: t.name }))} />
        <FilterSelect name="kind" label="Kind" value={kind} options={[{ value: "automotive", label: "Automotive" }, { value: "architectural", label: "Architectural" }, { value: "warranty", label: "Warranty" }]} />
        <label className="text-xs text-muted">
          <span className="sr-only">Scheduled from</span>
          <input type="date" name="from" defaultValue={from ?? ""} aria-label="Scheduled from" className="h-9 rounded-lg border border-border-strong bg-surface px-2 text-sm text-fg" />
        </label>
        <label className="text-xs text-muted">
          <span className="sr-only">Scheduled to</span>
          <input type="date" name="to" defaultValue={to ?? ""} aria-label="Scheduled to" className="h-9 rounded-lg border border-border-strong bg-surface px-2 text-sm text-fg" />
        </label>
      </FilterBar>
      <DataTable
        rows={rows}
        rowKey={(r) => r.j.id}
        rowHref={(r) => `/admin/jobs/${r.j.id}`}
        empty={<EmptyState title={q || status || kind || tech || from || to ? "No jobs match these filters" : "No jobs here"} description="Jobs are created when a customer approves an estimate, or from warranty claims." />}
        columns={[
          {
            key: "n",
            header: "Job",
            cell: (r) => (
              <span className="flex items-center gap-1.5">
                {r.j.number}
                {r.j.priority === "rush" ? <Badge tone="danger">Rush</Badge> : null}
              </span>
            ),
          },
          { key: "c", header: "Customer", cell: (r) => customerName(r.c) },
          { key: "v", header: "Vehicle / property", cell: (r) => <span className="text-sm">{r.v ? vehicleLabel(r.v) : (r.p?.name ?? r.j.title)}</span> },
          { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.j.status} label={JOB_STATUS_LABELS[r.j.status]} /> },
          { key: "d", header: "Scheduled", cell: (r) => <span className="text-xs text-muted">{r.j.scheduledStart ? formatInTz(r.j.scheduledStart, tz, "short") : "Not scheduled"}</span> },
          {
            key: "crew",
            header: "Crew",
            cell: (r) => {
              const mine = crew.filter((c) => c.jobId === r.j.id);
              return mine.length ? (
                <span className="flex -space-x-1">
                  {mine.map((m) => (
                    <span key={m.name} title={`${m.name} (${m.role})`} className="flex size-6 items-center justify-center rounded-full border-2 border-surface bg-surface-3 text-[10px] font-bold">
                      {initials(m.name)}
                    </span>
                  ))}
                </span>
              ) : (
                <span className="text-xs text-faint">—</span>
              );
            },
          },
          ...(locs.length > 1 ? [{ key: "l", header: "Location", cell: (r: (typeof rows)[number]) => <span className="text-xs text-muted">{r.loc}</span> }] : []),
          ...(showPrice ? [{ key: "t", header: "Total", className: "tabular text-right", headerClassName: "text-right", cell: (r: (typeof rows)[number]) => formatCents(r.j.priceTotalCents) }] : []),
        ]}
      />
      <Pagination path="/admin/jobs" page={page} pageSize={PAGE_SIZE} total={total} params={params} />
    </>
  );
}
