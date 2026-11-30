import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { AlertTriangle, ArrowLeft, Camera, ClipboardCheck, Hammer, MessageSquareWarning, PackagePlus, Ruler, Timer } from "lucide-react";
import { getDb } from "@/lib/db";
import { customers, files, filmProducts, filmRolls, inspectionItems, inspections, installationBays, inventoryItems, inventoryTransactions, jobAssignments, jobItems, jobs, locations, properties, timeEntries, users, vehicles } from "@/lib/db/schema";
import { requireStaff, can, canAccessLocation } from "@/lib/auth/session";
import { JOB_FLOW, JOB_STATUS_LABELS } from "@/lib/services/jobs";
import { INSTALLER_STEPS } from "@/lib/services/production";
import { StatusBadge } from "@/components/ui/primitives";
import { PhotoUploadForm } from "@/components/ops/photo-upload";
import { DraftScope } from "@/components/ops/draft-scope";
import { TXN_TYPE_LABELS, formatQty } from "@/components/ops/styles";
import { coverageLabel } from "@/lib/catalog/coverage";
import { formatInTz } from "@/lib/dates";
import { cn, customerName, initials, vehicleLabel } from "@/lib/utils";
import { uploadJobPhotosAction } from "@/app/admin/jobs/actions";
import { ItemToggle, QcChecklist, StartQcButton, TimerControls } from "@/app/admin/jobs/[id]/panels";
import { ClaimButton, IssueForm, MaterialRequestForm, RollUsage, StepButtons } from "../../widgets";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const db = await getDb();
  const [j] = await db.select({ number: jobs.number }).from(jobs).where(eq(jobs.id, id)).limit(1);
  return { title: j?.number ?? "Job" };
}

const STEP_LABEL: Record<string, string> = {
  ready_for_production: "Ready for production",
  tint_removal: "Start tint removal",
  preparation: "Start prep",
  installation: "Start installation",
  quality_inspection: "Request QC",
};

function Section({ icon: Icon, title, children, className }: { icon: React.ComponentType<{ className?: string }>; title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-2xl border-2 border-border bg-surface p-4 sm:p-5", className)}>
      <h2 className="mb-4 flex items-center gap-2 text-lg font-bold">
        <Icon className="size-5 text-brand" aria-hidden /> {title}
      </h2>
      {children}
    </section>
  );
}

export default async function InstallerJobPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff("jobs.view");
  const { id } = await params;
  const db = await getDb();
  const [job] = await db.select().from(jobs).where(and(eq(jobs.id, id), eq(jobs.orgId, ctx.orgId))).limit(1);
  if (!job || !canAccessLocation(ctx, job.locationId)) notFound();

  const [[customer], [vehicle], [property], [film], [loc], crew, items, qcs, photos, myEntries, [open], txns, others] = await Promise.all([
    db.select({ firstName: customers.firstName, lastName: customers.lastName, companyName: customers.companyName }).from(customers).where(eq(customers.id, job.customerId)).limit(1),
    job.vehicleId ? db.select().from(vehicles).where(eq(vehicles.id, job.vehicleId)).limit(1) : Promise.resolve([]),
    job.propertyId ? db.select().from(properties).where(eq(properties.id, job.propertyId)).limit(1) : Promise.resolve([]),
    job.filmProductId ? db.select({ name: filmProducts.name, installNotes: filmProducts.installNotes }).from(filmProducts).where(eq(filmProducts.id, job.filmProductId)).limit(1) : Promise.resolve([]),
    db.select({ name: locations.name, timezone: locations.timezone }).from(locations).where(eq(locations.id, job.locationId)).limit(1),
    db.select({ userId: jobAssignments.userId, role: jobAssignments.role, name: users.name }).from(jobAssignments).innerJoin(users, eq(users.id, jobAssignments.userId)).where(eq(jobAssignments.jobId, job.id)),
    db.select({ id: jobItems.id, description: jobItems.description, coverageKey: jobItems.coverageKey, isComplete: jobItems.isComplete }).from(jobItems).where(eq(jobItems.jobId, job.id)).orderBy(asc(jobItems.position)),
    db.select().from(inspections).where(and(eq(inspections.jobId, job.id), eq(inspections.kind, "qc"))).orderBy(desc(inspections.createdAt)),
    db.select().from(files).where(and(eq(files.orgId, ctx.orgId), eq(files.entityType, "job"), eq(files.entityId, job.id), eq(files.kind, "photo"))).orderBy(desc(files.createdAt)),
    db.select({ minutes: timeEntries.minutes }).from(timeEntries).where(and(eq(timeEntries.jobId, job.id), eq(timeEntries.userId, ctx.userId))),
    db.select().from(timeEntries).where(and(eq(timeEntries.userId, ctx.userId), isNull(timeEntries.endedAt))).limit(1),
    db
      .select({ id: inventoryTransactions.id, type: inventoryTransactions.type, quantity: inventoryTransactions.quantity, createdAt: inventoryTransactions.createdAt, item: inventoryItems.name, unit: inventoryItems.unit, roll: filmRolls.code })
      .from(inventoryTransactions)
      .innerJoin(inventoryItems, eq(inventoryItems.id, inventoryTransactions.itemId))
      .leftJoin(filmRolls, eq(filmRolls.id, inventoryTransactions.rollId))
      .where(eq(inventoryTransactions.jobId, job.id))
      .orderBy(desc(inventoryTransactions.createdAt))
      .limit(20),
    db.select({ id: inventoryItems.id, name: inventoryItems.name, unit: inventoryItems.unit, kind: inventoryItems.kind }).from(inventoryItems).where(and(eq(inventoryItems.orgId, ctx.orgId), eq(inventoryItems.isActive, true))).orderBy(asc(inventoryItems.name)),
  ]);
  const tz = loc?.timezone ?? "America/Chicago";
  const bay = job.bayId ? (await db.select({ name: installationBays.name }).from(installationBays).where(eq(installationBays.id, job.bayId)).limit(1))[0] : null;
  const pendingQc = qcs.find((q) => q.status === "pending") ?? null;
  const qcItems = pendingQc ? await db.select().from(inspectionItems).where(eq(inspectionItems.inspectionId, pendingQc.id)).orderBy(asc(inspectionItems.position)) : [];
  const lastQc = qcs.find((q) => q.status !== "pending") ?? null;
  const canUpdate = can(ctx, "jobs.update");
  const onCrew = crew.some((c) => c.userId === ctx.userId);
  const steps = (INSTALLER_STEPS[job.status] ?? []).filter((s) => JOB_FLOW[job.status].includes(s)).map((s) => ({ value: s, label: STEP_LABEL[s] ?? JOB_STATUS_LABELS[s] }));
  const baseMinutes = myEntries.reduce((s, e) => s + (e.minutes ?? 0), 0);
  const inShop = ["checked_in", "inspection_complete", "ready_for_production", "tint_removal", "preparation", "installation", "quality_inspection", "correction_required"].includes(job.status);
  const subject = vehicle ? vehicleLabel(vehicle) : (property?.name ?? job.title);

  return (
    <div className="space-y-5">
      <Link href="/installer" className="inline-flex h-12 items-center gap-2 rounded-lg px-1 text-base font-semibold text-muted hover:text-fg">
        <ArrowLeft className="size-5" aria-hidden /> All jobs
      </Link>

      <header className={cn("rounded-2xl border-2 bg-surface p-5", job.status === "correction_required" ? "border-danger" : "border-border")}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-lg font-bold">{job.number}</span>
          <StatusBadge status={job.status} label={JOB_STATUS_LABELS[job.status]} className="text-sm" />
          {job.priority === "rush" ? <span className="rounded-full bg-danger px-2.5 py-0.5 text-sm font-bold text-white">RUSH</span> : null}
        </div>
        <h1 className="mt-2 font-display text-3xl font-bold sm:text-4xl">{subject}</h1>
        <p className="mt-1 text-base text-muted">
          {[vehicle?.color, vehicle?.plate, customerName(customer)].filter(Boolean).join(" · ")}
          {property ? ` · ${[property.addressLine1, property.city].filter(Boolean).join(", ")}` : ""}
        </p>
        <div className="mt-4 rounded-2xl bg-brand px-5 py-4 text-brand-ink">
          <p className="text-xs font-bold uppercase tracking-widest opacity-70">Film & shade</p>
          <p className="text-3xl font-extrabold leading-tight sm:text-4xl">
            {film?.name ?? "Film not set"}
            {job.vlt ? <span className="ml-3">{job.vlt}% VLT</span> : null}
          </p>
        </div>
        <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-base">
          <span>
            <span className="text-muted">Scheduled </span>
            <strong>{job.scheduledStart ? formatInTz(job.scheduledStart, tz, "short") : "—"}</strong>
          </span>
          <span>
            <span className="text-muted">Bay </span>
            <strong>{bay?.name ?? "—"}</strong>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="text-muted">Crew</span>
            {crew.length ? (
              crew.map((c) => (
                <span key={c.userId} title={c.name} className={cn("flex size-9 items-center justify-center rounded-full text-sm font-bold", c.userId === ctx.userId ? "bg-brand text-brand-ink" : "bg-surface-3")}>
                  {initials(c.name)}
                </span>
              ))
            ) : (
              <strong className="text-warning">Unassigned</strong>
            )}
          </span>
        </div>
        {!onCrew && canUpdate && !["closed", "cancelled", "delivered"].includes(job.status) ? (
          <div className="mt-4 max-w-sm">
            <ClaimButton jobId={job.id} />
          </div>
        ) : null}
      </header>

      {job.status === "correction_required" ? (
        <div className="flex items-start gap-3 rounded-2xl border-2 border-danger bg-danger-bg p-4 text-danger">
          <AlertTriangle className="mt-0.5 size-6 shrink-0" aria-hidden />
          <div className="text-base">
            <p className="font-bold">Correction required</p>
            <p>QC failed{lastQc?.completedAt ? ` at ${formatInTz(lastQc.completedAt, tz, "time")}` : ""}. Fix the failed items, then tap Start installation to re-work and request QC again.</p>
          </div>
        </div>
      ) : null}

      {canUpdate ? (
        <Section icon={Hammer} title="Job status">
          {steps.length ? (
            <StepButtons jobId={job.id} steps={steps} />
          ) : (
            <p className="text-base text-muted">
              {["pending", "awaiting_deposit", "scheduled"].includes(job.status)
                ? "Waiting for check-in at the front desk. The customer signs the check-in inspection before production starts."
                : job.status === "checked_in"
                  ? "Check-in inspection in progress."
                  : job.status === "quality_inspection"
                    ? "Quality inspection in progress — complete the checklist below."
                    : `This job is ${JOB_STATUS_LABELS[job.status].toLowerCase()}.`}
            </p>
          )}
        </Section>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-2">
        {canUpdate && inShop ? (
          <Section icon={Timer} title="Time">
            <TimerControls jobId={job.id} runningSince={open?.jobId === job.id ? open.startedAt.toISOString() : null} otherJobRunning={Boolean(open && open.jobId !== job.id)} baseMinutes={baseMinutes} large />
          </Section>
        ) : null}

        <Section icon={ClipboardCheck} title="Coverage checklist">
          {items.length ? (
            <ul className="space-y-2">
              {items.map((it) => (
                <li key={it.id} className="flex items-center justify-between gap-3 rounded-xl bg-surface-2 px-4 py-3">
                  <div className="min-w-0">
                    <p className={cn("text-base font-semibold", it.isComplete && "text-muted line-through")}>{it.coverageKey ? coverageLabel(it.coverageKey) : it.description}</p>
                    {it.coverageKey && it.description !== coverageLabel(it.coverageKey) ? <p className="truncate text-sm text-muted">{it.description}</p> : null}
                  </div>
                  {canUpdate ? <ItemToggle itemId={it.id} complete={it.isComplete} large /> : null}
                </li>
              ))}
            </ul>
          ) : job.coverage.length ? (
            <ul className="space-y-2">
              {job.coverage.map((c) => (
                <li key={c} className="rounded-xl bg-surface-2 px-4 py-3 text-base font-semibold">
                  {coverageLabel(c)}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-base text-muted">No coverage listed — check the instructions.</p>
          )}
        </Section>
      </div>

      {job.instructions || job.customerNotes || film?.installNotes ? (
        <Section icon={MessageSquareWarning} title="Instructions & notes">
          <div className="space-y-3 text-base">
            {job.instructions ? (
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-muted">Instructions</p>
                <p className="whitespace-pre-wrap">{job.instructions}</p>
              </div>
            ) : null}
            {job.customerNotes ? (
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-muted">Customer notes</p>
                <p className="whitespace-pre-wrap">{job.customerNotes}</p>
              </div>
            ) : null}
            {film?.installNotes ? (
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-muted">Film install notes</p>
                <p className="whitespace-pre-wrap">{film.installNotes}</p>
              </div>
            ) : null}
          </div>
        </Section>
      ) : null}

      {canUpdate && (pendingQc || job.status === "installation" || job.status === "correction_required") ? (
        <Section icon={ClipboardCheck} title="Quality inspection" className="border-info/60">
          {pendingQc ? (
            <DraftScope storageKey={`installer-qc-${pendingQc.id}`}>
              <QcChecklist inspectionId={pendingQc.id} items={qcItems.map((q) => ({ id: q.id, label: q.label, required: q.required }))} large />
            </DraftScope>
          ) : job.status === "installation" ? (
            <StartQcButton jobId={job.id} large />
          ) : (
            <p className="text-base text-muted">Re-work the failed items, then start installation again before requesting a new QC.</p>
          )}
        </Section>
      ) : null}

      {canUpdate ? (
        <Section icon={Camera} title={`Photos (${photos.length})`}>
          <PhotoUploadForm action={uploadJobPhotosAction} hidden={{ jobId: job.id }} stages={[{ value: "before", label: "Before" }, { value: "during", label: "During" }, { value: "after", label: "After" }]} defaultStage={job.status === "quality_inspection" || job.status === "installation" ? "after" : "before"} allowVisibility={false} capture large />
          {photos.length ? (
            <ul className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {photos.slice(0, 18).map((p) => (
                <li key={p.id} className="relative overflow-hidden rounded-xl bg-surface-2">
                  <a href={`/api/files/${p.id}`} target="_blank" rel="noreferrer" className="block aspect-square">
                    <img src={`/api/files/${p.id}`} alt={`${p.stage ?? ""} photo`} loading="lazy" className="size-full object-cover" />
                  </a>
                  {p.stage ? <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold capitalize text-white">{p.stage}</span> : null}
                </li>
              ))}
            </ul>
          ) : null}
        </Section>
      ) : null}

      {canUpdate && inShop ? (
        <Section icon={Ruler} title="Material usage">
          <RollUsage jobId={job.id} items={others.filter((o) => o.kind !== "film").map((o) => ({ value: o.id, label: `${o.name} (${o.unit})` }))} />
          {txns.length ? (
            <ul className="mt-5 divide-y divide-border rounded-xl border border-border">
              {txns.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-base">
                  <span className="min-w-0 truncate">
                    <span className="font-semibold">{t.roll ?? t.item}</span>
                    <span className="text-muted"> · {TXN_TYPE_LABELS[t.type] ?? t.type}</span>
                  </span>
                  <span className="shrink-0 tabular font-semibold">{formatQty(Math.abs(t.quantity), t.unit)}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </Section>
      ) : null}

      {canUpdate ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <Section icon={AlertTriangle} title="Report an issue">
            <IssueForm jobId={job.id} />
          </Section>
          <Section icon={PackagePlus} title="Request materials">
            <MaterialRequestForm jobId={job.id} />
          </Section>
        </div>
      ) : null}
    </div>
  );
}
