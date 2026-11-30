import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { appointments, customers, jobs, users, vehicles, warranties, warrantyClaims } from "@/lib/db/schema";
import { requireStaff, can, canAccessLocation } from "@/lib/auth/session";
import { orgTimezone } from "@/lib/services/core";
import { claimTimeline, nextClaimStatuses } from "@/lib/services/warranty";
import { filesFor } from "@/lib/services/files";
import { Badge, Card, CardBody, CardHeader, DefinitionList, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { PhotoUploadForm } from "@/components/ops/photo-upload";
import { formatInTz } from "@/lib/dates";
import { customerName, formatPhone, titleCase, vehicleLabel } from "@/lib/utils";
import { uploadClaimPhotosAction } from "../../actions";
import { ClaimTransitionForm, ReplacementJobButton, ScheduleInspectionLink } from "../../panels";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const db = await getDb();
  const [c] = await db.select({ number: warrantyClaims.number }).from(warrantyClaims).where(eq(warrantyClaims.id, id)).limit(1);
  return { title: c ? `Claim ${c.number}` : "Claim" };
}

export default async function ClaimPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff("warranties.view");
  const { id } = await params;
  const db = await getDb();
  const [row] = await db
    .select({ c: warrantyClaims, w: warranties, cust: customers })
    .from(warrantyClaims)
    .innerJoin(warranties, eq(warranties.id, warrantyClaims.warrantyId))
    .innerJoin(customers, eq(customers.id, warrantyClaims.customerId))
    .where(and(eq(warrantyClaims.id, id), eq(warrantyClaims.orgId, ctx.orgId)))
    .limit(1);
  if (!row || !canAccessLocation(ctx, row.w.locationId)) notFound();
  const { c, w, cust } = row;
  const tz = await orgTimezone(db, ctx.orgId);
  const [timeline, photos, [veh], [replacement], [inspection]] = await Promise.all([
    claimTimeline(db, c.id),
    filesFor(db, ctx.orgId, "warranty_claim", c.id),
    w.vehicleId ? db.select().from(vehicles).where(eq(vehicles.id, w.vehicleId)).limit(1) : Promise.resolve([]),
    c.replacementJobId ? db.select({ id: jobs.id, number: jobs.number, status: jobs.status }).from(jobs).where(eq(jobs.id, c.replacementJobId)).limit(1) : Promise.resolve([]),
    c.inspectionAppointmentId ? db.select().from(appointments).where(eq(appointments.id, c.inspectionAppointmentId)).limit(1) : Promise.resolve([]),
  ]);
  const people = timeline.length ? await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, timeline.map((t) => t.userId).filter((x): x is string => Boolean(x)).concat(c.decidedBy ? [c.decidedBy] : []).concat([ctx.userId]))) : [];
  const canUpdate = can(ctx, "warranties.update");
  const next = nextClaimStatuses(c.status).filter((s) => s !== "replacement_scheduled");

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Warranties", href: "/admin/warranties" }, { label: "Claims", href: "/admin/warranties/claims" }, { label: c.number }]}
        title={
          <span className="flex flex-wrap items-center gap-2">
            Claim {c.number}
            <StatusBadge status={c.status} />
          </span>
        }
        description={`${c.issueType} · submitted ${formatInTz(c.createdAt, tz)}`}
        actions={
          <>
            {can(ctx, "calendar.create") && !["resolved", "denied"].includes(c.status) ? <ScheduleInspectionLink customerId={cust.id} /> : null}
            {replacement ? (
              <LinkButton href={`/admin/jobs/${replacement.id}`} size="sm" variant="outline">
                Replacement job {replacement.number}
              </LinkButton>
            ) : canUpdate && c.status === "approved" ? (
              <ReplacementJobButton claimId={c.id} />
            ) : null}
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Customer's report" />
            <CardBody>
              <p className="whitespace-pre-wrap text-sm">{c.description}</p>
              {c.decisionNote ? (
                <p className="mt-4 rounded-lg bg-surface-2 px-3 py-2 text-sm">
                  <span className="font-semibold">Decision{c.decidedAt ? ` (${formatInTz(c.decidedAt, tz, "date")}, ${people.find((p) => p.id === c.decidedBy)?.name ?? "staff"})` : ""}:</span> {c.decisionNote}
                </p>
              ) : null}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={`Photos (${photos.length})`} description="Customer-submitted and inspection photos." />
            <CardBody className="space-y-4">
              {photos.length ? (
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {photos.map((f) => (
                    <li key={f.id} className="overflow-hidden rounded-xl border border-border">
                      <a href={`/api/files/${f.id}`} target="_blank" rel="noreferrer" className="block aspect-[4/3] bg-surface-2">
                        {f.mime.startsWith("image/") ? <img src={`/api/files/${f.id}`} alt={f.caption ?? f.filename} loading="lazy" className="size-full object-cover" /> : <span className="flex h-full items-center justify-center text-xs">{f.filename}</span>}
                      </a>
                      <div className="flex items-center justify-between px-2 py-1 text-[11px] text-muted">
                        <span>{f.stage ? titleCase(f.stage) : "Photo"}</span>
                        <Badge tone={f.visibility === "customer" ? "success" : "neutral"}>{f.visibility === "customer" ? "Customer" : "Internal"}</Badge>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">No photos attached.</p>
              )}
              {canUpdate ? <PhotoUploadForm action={uploadClaimPhotosAction} hidden={{ claimId: c.id }} stages={[{ value: "inspection", label: "Inspection" }, { value: "before", label: "Before repair" }, { value: "after", label: "After repair" }]} defaultStage="inspection" /> : null}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Timeline" />
            <CardBody>
              <ol className="relative space-y-4 border-l border-border pl-5">
                {timeline.map((t) => (
                  <li key={t.id} className="relative">
                    <span className="absolute -left-[25px] top-1.5 size-2.5 rounded-full border-2 border-surface bg-brand" aria-hidden />
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      {titleCase(t.status)}
                      {t.customerVisible ? <Badge tone="info">Customer can see</Badge> : <Badge>Internal</Badge>}
                    </p>
                    {t.note ? <p className="whitespace-pre-wrap text-sm text-muted">{t.note}</p> : null}
                    <p className="text-xs text-faint">
                      {formatInTz(t.createdAt, tz)} · {people.find((p) => p.id === t.userId)?.name ?? "Customer / system"}
                    </p>
                  </li>
                ))}
              </ol>
            </CardBody>
          </Card>
        </div>
        <div className="space-y-6">
          {canUpdate ? (
            <Card>
              <CardHeader title="Update claim" description={c.status === "approved" ? "Create the replacement job (top right) to schedule the repair, or resolve the claim." : undefined} />
              <CardBody>
                <ClaimTransitionForm claimId={c.id} next={next} />
              </CardBody>
            </Card>
          ) : null}
          <Card>
            <CardHeader title="Warranty" />
            <CardBody>
              <DefinitionList
                className="sm:grid-cols-1"
                items={[
                  { label: "Warranty", value: <Link className="hover:underline" href={`/admin/warranties/${w.id}`}>{w.number}</Link> },
                  { label: "Status", value: <StatusBadge status={w.status} /> },
                  { label: "Film", value: [w.productSeries, w.vlt ? `${w.vlt}%` : null].filter(Boolean).join(" · ") || "—" },
                  { label: "Installed", value: w.installedOn },
                  { label: "Expires", value: w.expiresOn ?? "Per terms" },
                  { label: "Vehicle", value: veh ? `${vehicleLabel(veh)}${veh.vin ? ` · ${veh.vin}` : ""}` : "—" },
                  { label: "Lot", value: w.lotNumber ?? "—" },
                  ...(inspection ? [{ label: "Inspection", value: formatInTz(inspection.startsAt, tz, "short") }] : []),
                ]}
              />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Customer" />
            <CardBody>
              <DefinitionList
                className="sm:grid-cols-1"
                items={[
                  { label: "Name", value: can(ctx, "customers.view") ? <Link className="hover:underline" href={`/admin/customers/${cust.id}`}>{customerName(cust)}</Link> : customerName(cust) },
                  { label: "Phone", value: cust.phone ? <a className="hover:underline" href={`tel:${cust.phone}`}>{formatPhone(cust.phone)}</a> : "—" },
                  { label: "Email", value: cust.email ?? "—" },
                ]}
              />
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
