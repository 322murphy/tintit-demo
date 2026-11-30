import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { AlertTriangle, CalendarClock, Car, Home, MapPin, ShieldCheck, Users } from "lucide-react";
import { getDb } from "@/lib/db";
import {
  activities,
  appointments,
  changeOrders,
  customers,
  employeeProfiles,
  estimates,
  files,
  filmProducts,
  filmRolls,
  inspectionItems,
  inspections,
  installationBays,
  inventoryItems,
  inventoryTransactions,
  invoices,
  jobAssignments,
  jobItems,
  jobs,
  locations,
  materialReservations,
  properties,
  tasks,
  timeEntries,
  users,
  vehicles,
  warranties,
} from "@/lib/db/schema";
import { requireStaff, can, canAccessLocation } from "@/lib/auth/session";
import { JOB_FLOW, JOB_STATUS_LABELS, jobStatusTimeline } from "@/lib/services/jobs";
import { baysAt, techniciansAt } from "@/lib/services/calendar";
import { Alert, Badge, Card, CardBody, CardHeader, DataTable, DefinitionList, EmptyState, PageHeader, StatusBadge, Tabs } from "@/components/ui/primitives";
import { coverageLabel } from "@/lib/catalog/coverage";
import { formatCents } from "@/lib/money";
import { formatInTz, zonedDateKey, zonedParts } from "@/lib/dates";
import { cn, customerName, initials, titleCase, vehicleLabel } from "@/lib/utils";
import { PHOTO_STAGES, TXN_TYPE_LABELS, formatQty } from "@/components/ops/styles";
import { PhotoUploadForm } from "@/components/ops/photo-upload";
import { uploadJobPhotosAction } from "../actions";
import {
  ChangeOrderDecision,
  ChangeOrderForm,
  CheckInForm,
  CrewManager,
  ItemToggle,
  JobActionBar,
  JobDetailsForm,
  ManualTimeForm,
  OverrideQcForm,
  QcChecklist,
  ReleaseReservation,
  ReserveForm,
  StartQcButton,
  TimerControls,
  UsageForm,
  VisibilityToggle,
} from "./panels";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const db = await getDb();
  const [j] = await db.select({ number: jobs.number }).from(jobs).where(eq(jobs.id, id)).limit(1);
  return { title: j ? `Job ${j.number}` : "Job" };
}

const TABS = ["overview", "checkin", "photos", "materials", "time", "quality", "changes", "history"] as const;

export default async function JobPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireStaff("jobs.view");
  const { id } = await params;
  const sp = await searchParams;
  const tab = (TABS as readonly string[]).includes(sp.tab ?? "") ? sp.tab! : "overview";
  const db = await getDb();
  const [job] = await db.select().from(jobs).where(and(eq(jobs.id, id), eq(jobs.orgId, ctx.orgId))).limit(1);
  if (!job || !canAccessLocation(ctx, job.locationId)) notFound();

  const [[customer], [vehicle], [property], [film], [loc], crew, items, [appt], [estimate], invs, [warranty], insps, photos, crewProfiles] = await Promise.all([
    db.select().from(customers).where(eq(customers.id, job.customerId)).limit(1),
    job.vehicleId ? db.select().from(vehicles).where(eq(vehicles.id, job.vehicleId)).limit(1) : Promise.resolve([]),
    job.propertyId ? db.select().from(properties).where(eq(properties.id, job.propertyId)).limit(1) : Promise.resolve([]),
    job.filmProductId ? db.select().from(filmProducts).where(eq(filmProducts.id, job.filmProductId)).limit(1) : Promise.resolve([]),
    db.select().from(locations).where(eq(locations.id, job.locationId)).limit(1),
    db.select({ userId: jobAssignments.userId, role: jobAssignments.role, name: users.name }).from(jobAssignments).innerJoin(users, eq(users.id, jobAssignments.userId)).where(eq(jobAssignments.jobId, job.id)),
    db.select().from(jobItems).where(eq(jobItems.jobId, job.id)).orderBy(asc(jobItems.position)),
    job.appointmentId ? db.select().from(appointments).where(eq(appointments.id, job.appointmentId)).limit(1) : Promise.resolve([]),
    job.estimateId ? db.select({ id: estimates.id, number: estimates.number }).from(estimates).where(eq(estimates.id, job.estimateId)).limit(1) : Promise.resolve([]),
    db.select().from(invoices).where(eq(invoices.jobId, job.id)).orderBy(asc(invoices.createdAt)),
    db.select().from(warranties).where(eq(warranties.jobId, job.id)).limit(1),
    db.select({ i: inspections, inspector: users.name }).from(inspections).leftJoin(users, eq(users.id, inspections.inspectorId)).where(eq(inspections.jobId, job.id)).orderBy(desc(inspections.createdAt)),
    db.select().from(files).where(and(eq(files.orgId, ctx.orgId), eq(files.entityType, "job"), eq(files.entityId, job.id))).orderBy(desc(files.createdAt)),
    db.select({ userId: employeeProfiles.userId, cost: employeeProfiles.hourlyCostCents }).from(employeeProfiles).where(eq(employeeProfiles.orgId, ctx.orgId)),
  ]);
  const tz = loc?.timezone ?? "America/Chicago";
  const bay = job.bayId ? (await db.select({ name: installationBays.name }).from(installationBays).where(eq(installationBays.id, job.bayId)).limit(1))[0] : null;
  const canUpdate = can(ctx, "jobs.update");
  const canApprove = can(ctx, "jobs.approve");
  const canFin = can(ctx, "financials.view");
  const showPrice = canFin || can(ctx, "invoices.view") || can(ctx, "estimates.view");
  const filmLabel = film ? `${film.name}${job.vlt ? ` · ${job.vlt}% VLT` : ""}` : job.vlt ? `${job.vlt}% VLT` : "Film not set";
  const subject = vehicle ? vehicleLabel(vehicle) : (property?.name ?? job.title);
  const checkins = insps.filter((x) => x.i.kind === "checkin");
  const qcs = insps.filter((x) => x.i.kind === "qc");
  const pendingQc = qcs.find((x) => x.i.status === "pending") ?? null;

  const [timeRows, txns, reservations, cos, timeline, acts] = await Promise.all([
    db.select({ t: timeEntries, name: users.name }).from(timeEntries).innerJoin(users, eq(users.id, timeEntries.userId)).where(eq(timeEntries.jobId, job.id)).orderBy(desc(timeEntries.startedAt)),
    db
      .select({ t: inventoryTransactions, item: inventoryItems.name, unit: inventoryItems.unit, roll: filmRolls.code, by: users.name })
      .from(inventoryTransactions)
      .innerJoin(inventoryItems, eq(inventoryItems.id, inventoryTransactions.itemId))
      .leftJoin(filmRolls, eq(filmRolls.id, inventoryTransactions.rollId))
      .leftJoin(users, eq(users.id, inventoryTransactions.userId))
      .where(eq(inventoryTransactions.jobId, job.id))
      .orderBy(desc(inventoryTransactions.createdAt)),
    db
      .select({ r: materialReservations, item: inventoryItems.name, unit: inventoryItems.unit, roll: filmRolls.code })
      .from(materialReservations)
      .innerJoin(inventoryItems, eq(inventoryItems.id, materialReservations.itemId))
      .leftJoin(filmRolls, eq(filmRolls.id, materialReservations.rollId))
      .where(eq(materialReservations.jobId, job.id))
      .orderBy(desc(materialReservations.createdAt)),
    db.select({ co: changeOrders, by: users.name }).from(changeOrders).leftJoin(users, eq(users.id, changeOrders.requestedBy)).where(eq(changeOrders.jobId, job.id)).orderBy(desc(changeOrders.createdAt)),
    jobStatusTimeline(db, job.id),
    db.select({ a: activities, user: users.name }).from(activities).leftJoin(users, eq(users.id, activities.userId)).where(and(eq(activities.orgId, ctx.orgId), eq(activities.jobId, job.id))).orderBy(desc(activities.createdAt)).limit(100),
  ]);
  const timelineUsers = timeline.length ? await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, timeline.map((t) => t.userId).filter((x): x is string => Boolean(x)).concat(ctx.userId))) : [];
  const myOpen = (await db.select().from(timeEntries).where(and(eq(timeEntries.userId, ctx.userId), isNull(timeEntries.endedAt))).limit(1))[0] ?? null;
  const myMinutes = timeRows.filter((r) => r.t.userId === ctx.userId && r.t.minutes).reduce((s, r) => s + (r.t.minutes ?? 0), 0);

  // Resources for forms.
  const [bays, techs] = await Promise.all([baysAt(db, ctx.orgId, job.locationId), techniciansAt(db, ctx.orgId, job.locationId)]);
  const needMaterials = tab === "materials";
  const rolls = needMaterials
    ? await db
        .select({ r: filmRolls, item: inventoryItems.name, filmProductId: inventoryItems.filmProductId })
        .from(filmRolls)
        .innerJoin(inventoryItems, eq(inventoryItems.id, filmRolls.itemId))
        .where(and(eq(filmRolls.orgId, ctx.orgId), eq(filmRolls.locationId, job.locationId), inArray(filmRolls.status, ["in_stock", "in_use"])))
        .orderBy(asc(filmRolls.code))
    : [];
  const stockItems = needMaterials ? await db.select().from(inventoryItems).where(and(eq(inventoryItems.orgId, ctx.orgId), eq(inventoryItems.isActive, true))).orderBy(asc(inventoryItems.name)) : [];
  const qcItems = qcs.length ? await db.select().from(inspectionItems).where(inArray(inspectionItems.inspectionId, qcs.map((q) => q.i.id))).orderBy(asc(inspectionItems.position)) : [];
  const correctionIds = qcItems.map((q) => q.correctionTaskId).filter((x): x is string => Boolean(x));
  const correctionTasks = correctionIds.length ? await db.select().from(tasks).where(inArray(tasks.id, correctionIds)) : [];

  // Profit (financials only).
  const costOf = (userId: string) => crewProfiles.find((p) => p.userId === userId)?.cost ?? 0;
  const actualLaborCents = job.laborCostCents > 0 ? job.laborCostCents : timeRows.reduce((s, r) => s + Math.round(((r.t.minutes ?? 0) / 60) * costOf(r.t.userId)), 0);
  const crewCosts = crew.map((c) => costOf(c.userId)).filter((c) => c > 0);
  const techCosts = techs.map((t) => costOf(t.id)).filter((c) => c > 0);
  const rate = crewCosts.length ? crewCosts.reduce((a, b) => a + b, 0) / crewCosts.length : techCosts.length ? techCosts.reduce((a, b) => a + b, 0) / techCosts.length : 0;
  const estLaborCents = Math.round((job.estimatedLaborMin / 60) * rate);
  const estProfit = job.priceTotalCents - job.estimatedMaterialCents - estLaborCents;
  const actProfit = job.priceTotalCents - job.actualMaterialCents - actualLaborCents;
  const pct = (n: number) => (job.priceTotalCents > 0 ? `${((n / job.priceTotalCents) * 100).toFixed(1)}%` : "—");

  const next = JOB_FLOW[job.status];
  const allStatuses = (Object.keys(JOB_STATUS_LABELS) as (keyof typeof JOB_STATUS_LABELS)[]).filter((s) => s !== job.status).map((s) => ({ value: s, label: JOB_STATUS_LABELS[s] }));
  const schedEndParts = job.scheduledEnd ? zonedParts(job.scheduledEnd, tz) : null;
  const lead = crew.find((c) => c.role === "lead") ?? crew[0] ?? null;

  const tabs = [
    { key: "overview", label: "Overview" },
    { key: "checkin", label: "Check-in" },
    { key: "photos", label: "Photos", count: photos.filter((p) => p.kind === "photo").length },
    { key: "materials", label: "Materials", count: txns.length },
    { key: "time", label: "Time", count: timeRows.length },
    { key: "quality", label: "Quality" },
    { key: "changes", label: "Change orders", count: cos.length },
    { key: "history", label: "History" },
  ].map((t) => ({ ...t, href: `/admin/jobs/${job.id}?tab=${t.key}` }));

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Jobs", href: "/admin/jobs" }, { label: job.number }]}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {job.number}
            <StatusBadge status={job.status} label={JOB_STATUS_LABELS[job.status]} />
            {job.priority === "rush" ? <Badge tone="danger">Rush</Badge> : null}
            <Badge>{titleCase(job.kind)}</Badge>
            {job.isSample ? <Badge tone="warning">Sample</Badge> : null}
          </span>
        }
        description={
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            {can(ctx, "customers.view") ? (
              <Link href={`/admin/customers/${customer.id}`} className="font-medium text-fg hover:underline">
                {customerName(customer)}
              </Link>
            ) : (
              <span className="font-medium text-fg">{customerName(customer)}</span>
            )}
            <span>{job.title}</span>
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" aria-hidden /> {loc?.name}
            </span>
          </span>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">{vehicle ? <Car className="size-3.5" aria-hidden /> : <Home className="size-3.5" aria-hidden />} {vehicle ? "Vehicle" : "Property"}</p>
          <p className="mt-1 font-semibold">{subject}</p>
          <p className="text-xs text-muted">{vehicle ? [vehicle.color, vehicle.plate, vehicle.vin].filter(Boolean).join(" · ") || "No VIN/plate yet" : [property?.addressLine1, property?.city].filter(Boolean).join(", ")}</p>
        </div>
        <div className="rounded-xl border border-brand/40 bg-brand/10 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">Film & shade</p>
          <p className="mt-1 font-semibold">{filmLabel}</p>
          <p className="text-xs text-muted">{job.coverage.length ? job.coverage.map(coverageLabel).join(", ") : "Coverage per items"}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
            <CalendarClock className="size-3.5" aria-hidden /> Scheduled
          </p>
          <p className="mt-1 font-semibold">{job.scheduledStart ? formatInTz(job.scheduledStart, tz, "short") : "Not scheduled"}</p>
          <p className="text-xs text-muted">
            {job.scheduledEnd ? `until ${formatInTz(job.scheduledEnd, tz, "time")}` : ""}
            {bay ? ` · ${bay.name}` : ""}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
            <Users className="size-3.5" aria-hidden /> Crew
          </p>
          {crew.length ? (
            <div className="mt-1 flex flex-wrap gap-1.5">
              {crew.map((c) => (
                <span key={c.userId} className="inline-flex items-center gap-1 rounded-full bg-surface-3 px-2 py-0.5 text-xs font-medium">
                  <span className="font-bold">{initials(c.name)}</span> {c.name.split(" ")[0]}
                  {c.role === "lead" ? <span className="text-muted">· lead</span> : null}
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-sm text-warning">No crew assigned</p>
          )}
        </div>
      </div>

      {canUpdate ? (
        <JobActionBar
          jobId={job.id}
          status={job.status}
          statusLabel={JOB_STATUS_LABELS[job.status]}
          next={next.map((s) => ({ value: s, label: JOB_STATUS_LABELS[s] }))}
          canOverride={canApprove}
          allStatuses={allStatuses}
        />
      ) : null}
      {job.status === "correction_required" ? (
        <Alert tone="danger" className="mb-4" title="Correction required">
          Quality inspection failed. Fix the items in the Quality tab, then move back to Installation or re-inspect.
        </Alert>
      ) : null}

      <Tabs tabs={tabs} active={tab} />

      {tab === "overview" ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <Card>
              <CardHeader title="Coverage & work items" description={items.length ? `${items.filter((i) => i.isComplete).length} of ${items.length} complete` : undefined} />
              <CardBody>
                {job.coverage.length ? (
                  <div className="mb-4 flex flex-wrap gap-1.5">
                    {job.coverage.map((c) => (
                      <Badge key={c} tone="brand">
                        {coverageLabel(c)}
                      </Badge>
                    ))}
                  </div>
                ) : null}
                {items.length === 0 ? (
                  <p className="text-sm text-muted">No line items on this job.</p>
                ) : (
                  <ul className="divide-y divide-border">
                    {items.map((it) => (
                      <li key={it.id} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <p className={cn("text-sm font-medium", it.isComplete && "text-muted line-through")}>{it.description}</p>
                          {it.coverageKey ? <p className="text-xs text-muted">{coverageLabel(it.coverageKey)}</p> : null}
                        </div>
                        <div className="flex items-center gap-3">
                          {showPrice ? <span className="tabular text-sm text-muted">{formatCents(it.totalCents)}</span> : null}
                          {canUpdate ? <ItemToggle itemId={it.id} complete={it.isComplete} /> : it.isComplete ? <Badge tone="success">Done</Badge> : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="Instructions & notes" />
              <CardBody>
                {canUpdate ? (
                  <JobDetailsForm job={{ id: job.id, instructions: job.instructions, customerNotes: job.customerNotes, internalNotes: job.internalNotes, priority: job.priority, bayId: job.bayId, poNumber: job.poNumber }} bays={bays} />
                ) : (
                  <DefinitionList
                    items={[
                      { label: "Installer instructions", value: job.instructions },
                      { label: "Customer-facing notes", value: job.customerNotes },
                      { label: "Internal notes", value: job.internalNotes },
                    ]}
                  />
                )}
              </CardBody>
            </Card>
          </div>
          <div className="space-y-6">
            <Card>
              <CardHeader title="Crew" description="Lead installer appears on the production board and warranty." />
              <CardBody>
                <CrewManager jobId={job.id} crew={crew} techs={techs} canEdit={canUpdate} />
              </CardBody>
            </Card>
            {canFin ? (
              <Card>
                <CardHeader title="Profitability" description="Estimated from the quote vs. actual usage and time." />
                <CardBody>
                  <table className="w-full text-sm">
                    <thead className="text-xs text-muted">
                      <tr>
                        <th className="pb-2 text-left font-medium" />
                        <th className="pb-2 text-right font-medium">Estimated</th>
                        <th className="pb-2 text-right font-medium">Actual</th>
                      </tr>
                    </thead>
                    <tbody className="tabular divide-y divide-border">
                      <tr>
                        <td className="py-1.5">Price</td>
                        <td className="py-1.5 text-right">{formatCents(job.priceTotalCents)}</td>
                        <td className="py-1.5 text-right">{formatCents(job.priceTotalCents)}</td>
                      </tr>
                      <tr>
                        <td className="py-1.5">Material</td>
                        <td className="py-1.5 text-right">{formatCents(job.estimatedMaterialCents)}</td>
                        <td className="py-1.5 text-right">{formatCents(job.actualMaterialCents)}</td>
                      </tr>
                      <tr>
                        <td className="py-1.5">
                          Labor
                          <span className="block text-[11px] text-muted">
                            {job.estimatedLaborMin} min est · {timeRows.reduce((s, r) => s + (r.t.minutes ?? 0), 0)} min logged
                          </span>
                        </td>
                        <td className="py-1.5 text-right">{formatCents(estLaborCents)}</td>
                        <td className="py-1.5 text-right">{formatCents(actualLaborCents)}</td>
                      </tr>
                      <tr className="font-semibold">
                        <td className="py-1.5">Gross profit</td>
                        <td className={cn("py-1.5 text-right", estProfit < 0 && "text-danger")}>{formatCents(estProfit)}</td>
                        <td className={cn("py-1.5 text-right", actProfit < 0 && "text-danger")}>{formatCents(actProfit)}</td>
                      </tr>
                      <tr>
                        <td className="py-1.5">Margin</td>
                        <td className="py-1.5 text-right">{pct(estProfit)}</td>
                        <td className="py-1.5 text-right">{pct(actProfit)}</td>
                      </tr>
                    </tbody>
                  </table>
                  <p className="mt-3 text-xs text-muted">Estimated labor uses the crew&apos;s average hourly cost. Actual labor {job.laborCostCents > 0 ? "was locked at completion" : "is calculated from logged time"}; actual material comes from recorded roll usage and waste.</p>
                </CardBody>
              </Card>
            ) : null}
            <Card>
              <CardHeader title="Linked records" />
              <CardBody>
                <ul className="space-y-2 text-sm">
                  {estimate ? (
                    <li>
                      Estimate:{" "}
                      <Link className="font-medium hover:underline" href={`/admin/estimates/${estimate.id}`}>
                        {estimate.number}
                      </Link>
                    </li>
                  ) : null}
                  {appt ? (
                    <li>
                      Appointment:{" "}
                      <Link className="font-medium hover:underline" href={`/admin/calendar?view=day&date=${zonedDateKey(appt.startsAt, tz)}&loc=${job.locationId}`}>
                        {formatInTz(appt.startsAt, tz, "short")}
                      </Link>{" "}
                      <StatusBadge status={appt.status} />
                    </li>
                  ) : (
                    <li className="text-muted">
                      No appointment.{" "}
                      {can(ctx, "calendar.create") && ["pending", "awaiting_deposit", "scheduled"].includes(job.status) ? (
                        <Link className="font-medium text-fg hover:underline" href={`/admin/calendar/new?customerId=${job.customerId}&jobId=${job.id}`}>
                          Book one
                        </Link>
                      ) : null}
                    </li>
                  )}
                  {invs.map((inv) => (
                    <li key={inv.id}>
                      {titleCase(inv.kind)} invoice:{" "}
                      {can(ctx, "invoices.view") ? (
                        <Link className="font-medium hover:underline" href={`/admin/invoices/${inv.id}`}>
                          {inv.number}
                        </Link>
                      ) : (
                        inv.number
                      )}{" "}
                      <StatusBadge status={inv.status} />
                    </li>
                  ))}
                  {warranty ? (
                    <li className="flex items-center gap-1">
                      <ShieldCheck className="size-4 text-success" aria-hidden /> Warranty:{" "}
                      {can(ctx, "warranties.view") ? (
                        <Link className="font-medium hover:underline" href={`/admin/warranties/${warranty.id}`}>
                          {warranty.number}
                        </Link>
                      ) : (
                        warranty.number
                      )}
                    </li>
                  ) : (
                    <li className="text-muted">Warranty is issued automatically when the job is completed.</li>
                  )}
                </ul>
              </CardBody>
            </Card>
          </div>
        </div>
      ) : null}

      {tab === "checkin" ? (
        checkins.length ? (
          <div className="space-y-6">
            {checkins.map(({ i, inspector }) => {
              const d = i.data as Record<string, unknown>;
              const v = (k: string) => (d[k] === undefined || d[k] === null || d[k] === "" ? "—" : String(d[k]));
              return (
                <Card key={i.id}>
                  <CardHeader title="Check-in inspection" description={`Recorded ${formatInTz(i.completedAt ?? i.createdAt, tz)} by ${inspector ?? "staff"}`} actions={<StatusBadge status={i.status === "passed" ? "completed" : i.status} label={titleCase(i.status)} />} />
                  <CardBody className="grid gap-6 lg:grid-cols-3">
                    <DefinitionList
                      className="lg:col-span-2"
                      items={[
                        { label: "VIN", value: <span className="font-mono">{v("vin")}</span> },
                        { label: "Plate", value: v("plate") },
                        { label: "Odometer", value: v("odometer") },
                        { label: "Estimated completion", value: v("estimatedCompletion") },
                        { label: "Existing damage", value: v("existingDamage") },
                        { label: "Existing tint", value: v("existingTint") },
                        { label: "Glass condition", value: v("glassCondition") },
                        { label: "Customer belongings", value: v("belongings") },
                        { label: "Film confirmed", value: d.filmConfirmed ? `Yes — ${filmLabel}` : "No" },
                        { label: "Shade confirmed", value: d.shadeConfirmed ? `Yes${job.vlt ? ` — ${job.vlt}% VLT` : ""}` : "No" },
                        { label: "Notes", value: i.notes ?? "—" },
                      ]}
                    />
                    <div>
                      <p className="text-xs text-muted">Customer authorization</p>
                      <div className="mt-1 flex h-36 items-center justify-center rounded-lg border border-border bg-white p-2">
                        {i.signatureData?.startsWith("data:image") ? (
                          <img src={i.signatureData} alt={`Signature of ${i.signatureName}`} className="max-h-full max-w-full" />
                        ) : (
                          <span className="font-serif text-3xl italic text-neutral-800">{i.signatureData}</span>
                        )}
                      </div>
                      <p className="mt-1 text-sm font-medium">{i.signatureName}</p>
                    </div>
                  </CardBody>
                </Card>
              );
            })}
          </div>
        ) : ["pending", "scheduled", "awaiting_deposit"].includes(job.status) && canUpdate ? (
          <Card className="max-w-4xl">
            <CardHeader title="Vehicle / site check-in" description="Walk around with the customer, record condition, confirm the film and shade, and capture their authorization signature." />
            <CardBody>
              {job.status === "awaiting_deposit" && !canApprove ? (
                <Alert tone="warning" className="mb-4">
                  The deposit hasn&apos;t been received. A manager must complete this check-in.
                </Alert>
              ) : null}
              <CheckInForm
                jobId={job.id}
                filmLabel={filmLabel}
                vlt={job.vlt}
                isVehicle={Boolean(vehicle)}
                defaults={{
                  vin: vehicle?.vin ?? "",
                  plate: vehicle?.plate ?? "",
                  existingTint: vehicle?.existingTint ?? "",
                  technicianId: lead?.userId ?? appt?.technicianId ?? "",
                  bayId: job.bayId ?? appt?.bayId ?? "",
                  estimatedCompletion: schedEndParts ? `${String(schedEndParts.hour).padStart(2, "0")}:${String(schedEndParts.minute).padStart(2, "0")}` : "",
                  signatureName: customerName(customer),
                }}
                techs={techs}
                bays={bays}
              />
            </CardBody>
          </Card>
        ) : (
          <EmptyState title="No check-in recorded" description={job.status === "cancelled" ? "This job was cancelled." : "This job moved past check-in without an inspection (manager override)."} />
        )
      ) : null}

      {tab === "photos" ? (
        <div className="space-y-6">
          {canUpdate ? (
            <Card>
              <CardHeader title="Add photos" description="Before, during and after photos protect you on warranty claims. Mark the best ones visible to the customer." />
              <CardBody>
                <PhotoUploadForm action={uploadJobPhotosAction} hidden={{ jobId: job.id }} defaultStage={["pending", "scheduled", "checked_in"].includes(job.status) ? "checkin" : "during"} />
              </CardBody>
            </Card>
          ) : null}
          {photos.filter((p) => p.kind === "photo").length === 0 ? (
            <EmptyState title="No photos yet" description="Upload check-in and completion photos from here or the installer app." />
          ) : (
            PHOTO_STAGES.concat([{ value: "other", label: "Other" }]).map((s) => {
              const list = photos.filter((p) => p.kind === "photo" && (s.value === "other" ? !PHOTO_STAGES.some((x) => x.value === p.stage) : p.stage === s.value));
              if (!list.length) return null;
              return (
                <section key={s.value}>
                  <h3 className="mb-2 text-sm font-semibold">
                    {s.label} <span className="text-muted">({list.length})</span>
                  </h3>
                  <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                    {list.map((p) => (
                      <li key={p.id} className="overflow-hidden rounded-xl border border-border bg-surface">
                        <a href={`/api/files/${p.id}`} target="_blank" rel="noreferrer" className="block aspect-[4/3] bg-surface-2">
                          <img src={`/api/files/${p.id}`} alt={`${s.label} photo ${p.filename}`} loading="lazy" className="size-full object-cover" />
                        </a>
                        <div className="flex items-center justify-between gap-2 px-2 py-1.5">
                          <span className="truncate text-[11px] text-muted">{formatInTz(p.createdAt, tz, "short")}</span>
                          {canUpdate ? <VisibilityToggle fileId={p.id} visibility={p.visibility} /> : <Badge tone={p.visibility === "customer" ? "success" : "neutral"}>{p.visibility === "customer" ? "Customer" : "Internal"}</Badge>}
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })
          )}
        </div>
      ) : null}

      {tab === "materials" ? (
        <div className="space-y-6">
          {canUpdate ? (
            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader title="Record material usage" description="Deducts from the roll and the location's stock, and adds the cost to this job." />
                <CardBody>
                  <UsageForm
                    jobId={job.id}
                    rolls={rolls.filter((r) => !job.filmProductId || r.filmProductId === job.filmProductId).map((r) => ({ id: r.r.id, label: `${r.r.code} · ${r.item} · ${r.r.widthIn}"`, remaining: r.r.remainingFt }))}
                    otherRolls={rolls.filter((r) => job.filmProductId && r.filmProductId !== job.filmProductId).map((r) => ({ id: r.r.id, label: `${r.r.code} · ${r.item} · ${r.r.widthIn}"`, remaining: r.r.remainingFt }))}
                    items={stockItems.filter((i) => i.kind !== "film").map((i) => ({ id: i.id, label: `${i.name} (${i.unit})` }))}
                    filmLabel={film?.name ?? null}
                  />
                </CardBody>
              </Card>
              <Card>
                <CardHeader title="Reserve material" description="Holds stock for this job so it isn't promised elsewhere." />
                <CardBody>
                  <ReserveForm jobId={job.id} items={stockItems.map((i) => ({ id: i.id, label: `${i.name} (${i.unit})`, filmProductId: i.filmProductId }))} rolls={rolls.map((r) => ({ id: r.r.id, itemId: r.r.itemId, label: `${r.r.code} · ${r.r.remainingFt.toFixed(1)} ft left` }))} defaultFilmProductId={job.filmProductId} />
                </CardBody>
              </Card>
            </div>
          ) : null}
          <Card>
            <CardHeader title="Reservations" />
            <DataTable
              className="rounded-none border-0"
              rows={reservations}
              rowKey={(r) => r.r.id}
              empty={<p className="px-5 py-6 text-sm text-muted">No material reserved.</p>}
              columns={[
                { key: "i", header: "Item", cell: (r) => r.item },
                { key: "roll", header: "Roll", cell: (r) => r.roll ?? "—" },
                { key: "q", header: "Quantity", cell: (r) => formatQty(r.r.quantity, r.unit) },
                { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.r.status === "active" ? "pending" : r.r.status === "consumed" ? "completed" : "cancelled"} label={titleCase(r.r.status)} /> },
                { key: "a", header: "", cell: (r) => (canUpdate && r.r.status === "active" ? <ReleaseReservation reservationId={r.r.id} /> : null) },
              ]}
            />
          </Card>
          <Card>
            <CardHeader title="Material transactions" description={canFin ? `Actual material cost: ${formatCents(job.actualMaterialCents)}` : undefined} />
            <DataTable
              className="rounded-none border-0"
              rows={txns}
              rowKey={(r) => r.t.id}
              empty={<p className="px-5 py-6 text-sm text-muted">No material recorded yet.</p>}
              columns={[
                { key: "d", header: "When", cell: (r) => <span className="text-xs text-muted">{formatInTz(r.t.createdAt, tz, "short")}</span> },
                { key: "t", header: "Type", cell: (r) => TXN_TYPE_LABELS[r.t.type] ?? r.t.type },
                { key: "i", header: "Item", cell: (r) => r.item },
                { key: "r", header: "Roll", cell: (r) => r.roll ?? "—" },
                { key: "q", header: "Qty", className: "tabular", cell: (r) => formatQty(r.t.quantity, r.unit) },
                ...(canFin ? [{ key: "c", header: "Cost", className: "tabular text-right", headerClassName: "text-right", cell: (r: (typeof txns)[number]) => formatCents(Math.abs(r.t.totalCostCents)) }] : []),
                { key: "u", header: "By", cell: (r) => <span className="text-xs text-muted">{r.by ?? "—"}</span> },
              ]}
            />
          </Card>
        </div>
      ) : null}

      {tab === "time" ? (
        <div className="space-y-6">
          {canUpdate ? (
            <Card>
              <CardHeader title="My timer" description="One timer runs at a time; starting here stops a timer on another job." />
              <CardBody>
                <TimerControls jobId={job.id} runningSince={myOpen?.jobId === job.id ? myOpen.startedAt.toISOString() : null} otherJobRunning={Boolean(myOpen && myOpen.jobId !== job.id)} baseMinutes={myMinutes} />
              </CardBody>
            </Card>
          ) : null}
          <Card>
            <CardHeader title="Time entries" description={`${timeRows.reduce((s, r) => s + (r.t.minutes ?? 0), 0)} minutes logged · ${job.estimatedLaborMin} estimated`} />
            <DataTable
              className="rounded-none border-0"
              rows={timeRows}
              rowKey={(r) => r.t.id}
              empty={<p className="px-5 py-6 text-sm text-muted">No time logged yet.</p>}
              columns={[
                { key: "u", header: "Team member", cell: (r) => r.name },
                { key: "s", header: "Start", cell: (r) => formatInTz(r.t.startedAt, tz, "short") },
                { key: "e", header: "End", cell: (r) => (r.t.endedAt ? formatInTz(r.t.endedAt, tz, "time") : <Badge tone="brand">Running</Badge>) },
                { key: "m", header: "Minutes", className: "tabular", cell: (r) => r.t.minutes ?? "—" },
                { key: "n", header: "Note", cell: (r) => <span className="text-xs text-muted">{r.t.note ?? ""}</span> },
              ]}
            />
          </Card>
          {canApprove ? (
            <Card className="max-w-3xl">
              <CardHeader title="Add time manually" description="For missed clock-ins. Recorded in the audit log." />
              <CardBody>
                <ManualTimeForm jobId={job.id} staff={techs.map((t) => ({ id: t.id, name: t.name }))} defaultDate={zonedDateKey(new Date(), tz)} />
              </CardBody>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === "quality" ? (
        <div className="space-y-6">
          {pendingQc ? (
            <Card>
              <CardHeader title="Quality inspection in progress" description="Record a result for every item. Failed items create correction tasks and send the job to Correction required." />
              <CardBody>
                {canUpdate ? (
                  <QcChecklist inspectionId={pendingQc.i.id} items={qcItems.filter((q) => q.inspectionId === pendingQc.i.id).map((q) => ({ id: q.id, label: q.label, required: q.required }))} />
                ) : (
                  <p className="text-sm text-muted">Awaiting inspection.</p>
                )}
              </CardBody>
            </Card>
          ) : canUpdate && ["installation", "quality_inspection", "correction_required"].includes(job.status) ? (
            <Card>
              <CardBody className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-semibold">Ready for quality inspection?</p>
                  <p className="text-sm text-muted">Opens the {job.kind === "architectural" ? "architectural" : "automotive"} QC checklist and moves the job to Quality inspection.</p>
                </div>
                <StartQcButton jobId={job.id} />
              </CardBody>
            </Card>
          ) : null}
          {qcs.length === 0 ? <EmptyState title="No quality inspections yet" description="QC starts after installation." /> : null}
          {qcs
            .filter((q) => q.i.status !== "pending")
            .map(({ i, inspector }) => {
              const list = qcItems.filter((q) => q.inspectionId === i.id);
              return (
                <Card key={i.id}>
                  <CardHeader
                    title={`Quality inspection — ${titleCase(i.status)}`}
                    description={`${formatInTz(i.completedAt ?? i.createdAt, tz)} · ${inspector ?? "staff"}${i.overrideReason ? ` · Override: ${i.overrideReason}` : ""}`}
                    actions={<StatusBadge status={i.status === "passed" ? "completed" : i.status === "failed" ? "failed" : "pending"} label={titleCase(i.status)} />}
                  />
                  <ul className="divide-y divide-border">
                    {list.map((q) => {
                      const t = correctionTasks.find((x) => x.id === q.correctionTaskId);
                      return (
                        <li key={q.id} className="flex flex-wrap items-start justify-between gap-2 px-5 py-2.5 text-sm">
                          <div className="min-w-0">
                            <p className="font-medium">{q.label}</p>
                            {q.note ? <p className="text-xs text-muted">{q.note}</p> : null}
                            {t ? (
                              <p className="mt-0.5 flex items-center gap-1 text-xs text-danger">
                                <AlertTriangle className="size-3" aria-hidden /> Correction task:{" "}
                                <Link href={`/admin/tasks/${t.id}`} className="font-medium underline">
                                  {t.title}
                                </Link>{" "}
                                ({titleCase(t.status)})
                              </p>
                            ) : null}
                          </div>
                          <StatusBadge status={q.result === "pass" ? "completed" : q.result === "fail" ? "failed" : "neutral"} label={q.result === "na" ? "N/A" : titleCase(q.result)} />
                        </li>
                      );
                    })}
                  </ul>
                  {canApprove && i.status === "failed" ? (
                    <CardBody className="border-t border-border">
                      <OverrideQcForm inspectionId={i.id} />
                    </CardBody>
                  ) : null}
                </Card>
              );
            })}
          {canApprove && pendingQc ? (
            <Card>
              <CardHeader title="Manager override" description="Pass QC without completing the checklist. Use sparingly — it's audited." />
              <CardBody>
                <OverrideQcForm inspectionId={pendingQc.i.id} />
              </CardBody>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === "changes" ? (
        <div className="space-y-6">
          {canUpdate && showPrice && !["closed", "cancelled", "delivered"].includes(job.status) ? (
            <Card className="max-w-3xl">
              <CardHeader title="Add change order" description="Extra work or credits agreed with the customer. Approved amounts are added to the final invoice." />
              <CardBody>
                <ChangeOrderForm jobId={job.id} />
              </CardBody>
            </Card>
          ) : null}
          <Card>
            <CardHeader title="Change orders" />
            {cos.length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted">No change orders.</p>
            ) : (
              <ul className="divide-y divide-border">
                {cos.map(({ co, by }) => (
                  <li key={co.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{co.description}</p>
                      <p className="text-xs text-muted">
                        Requested by {by ?? "staff"} · {formatInTz(co.createdAt, tz, "short")}
                        {co.approvedByName ? ` · ${co.status === "approved" ? "Approved" : "Declined"} by ${co.approvedByName}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      {showPrice ? <span className={cn("tabular text-sm font-semibold", co.amountCents < 0 && "text-success")}>{formatCents(co.amountCents)}</span> : null}
                      <StatusBadge status={co.status === "pending" ? "pending" : co.status === "approved" ? "approved" : "declined"} />
                    </div>
                    {co.status === "pending" && canUpdate && showPrice ? <ChangeOrderDecision changeOrderId={co.id} defaultName={customerName(customer)} /> : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      ) : null}

      {tab === "history" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="Status history" />
            <CardBody>
              {timeline.length === 0 ? <p className="text-sm text-muted">No status changes yet.</p> : null}
              <ol className="relative space-y-4 border-l border-border pl-5">
                {[...timeline].reverse().map((t) => (
                  <li key={t.id} className="relative">
                    <span className={cn("absolute -left-[25px] top-1.5 size-2.5 rounded-full border-2 border-surface", t.isOverride ? "bg-danger" : "bg-brand")} aria-hidden />
                    <p className="text-sm font-medium">
                      {t.fromStatus ? `${JOB_STATUS_LABELS[t.fromStatus as keyof typeof JOB_STATUS_LABELS] ?? t.fromStatus} → ` : ""}
                      {JOB_STATUS_LABELS[t.toStatus as keyof typeof JOB_STATUS_LABELS] ?? t.toStatus}
                      {t.isOverride ? <Badge tone="danger" className="ml-2">Override</Badge> : null}
                    </p>
                    {t.reason ? <p className="text-sm text-muted">{t.reason}</p> : null}
                    <p className="text-xs text-faint">
                      {formatInTz(t.createdAt, tz)} · {timelineUsers.find((u) => u.id === t.userId)?.name ?? "System"}
                    </p>
                  </li>
                ))}
              </ol>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Activity" />
            <CardBody>
              {acts.length === 0 ? <p className="text-sm text-muted">No activity yet.</p> : null}
              <ol className="relative space-y-4 border-l border-border pl-5">
                {acts.map(({ a, user }) => (
                  <li key={a.id} className="relative">
                    <span className="absolute -left-[25px] top-1.5 size-2.5 rounded-full border-2 border-surface bg-surface-3" aria-hidden />
                    <p className="text-sm font-medium">{a.summary}</p>
                    {a.body ? <p className="whitespace-pre-wrap text-sm text-muted">{a.body}</p> : null}
                    <p className="text-xs text-faint">
                      {formatInTz(a.createdAt, tz)} · {user ?? "System"}
                    </p>
                  </li>
                ))}
              </ol>
            </CardBody>
          </Card>
        </div>
      ) : null}
    </>
  );
}
