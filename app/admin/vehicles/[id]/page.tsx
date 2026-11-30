import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, desc, eq } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { appointments, customers, estimates, filmProducts, fleetAccounts, jobs, vehicleClasses, vehicles, warranties } from "@/lib/db/schema";
import { requireStaff, can, canAccessLocation } from "@/lib/auth/session";
import { orgTimezone } from "@/lib/services/core";
import { Badge, Card, CardBody, CardHeader, DataTable, DefinitionList, PageHeader, Stat, StatusBadge, Tabs } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { formatCents } from "@/lib/money";
import { formatInTz, relativeTime } from "@/lib/dates";
import { customerName, formatPhone, vehicleLabel } from "@/lib/utils";
import { coverageLabel } from "@/lib/catalog/coverage";
import { ReassignDialog, VehicleEditForm } from "../vehicle-forms";

const isUuid = (s: string) => /^[0-9a-f-]{36}$/i.test(s);

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  if (!isUuid(id)) return { title: "Vehicle" };
  const db = await getDb();
  const [v] = await db.select().from(vehicles).where(eq(vehicles.id, id)).limit(1);
  return { title: v ? vehicleLabel(v) : "Vehicle" };
}

export default async function VehiclePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireStaff("customers.view");
  const { id } = await params;
  const { tab = "history" } = await searchParams;
  if (!isUuid(id)) notFound();
  const db = await getDb();
  const [row] = await db
    .select({ v: vehicles, c: customers, fleet: fleetAccounts, cls: vehicleClasses })
    .from(vehicles)
    .leftJoin(customers, eq(customers.id, vehicles.customerId))
    .leftJoin(fleetAccounts, eq(fleetAccounts.id, vehicles.fleetAccountId))
    .leftJoin(vehicleClasses, eq(vehicleClasses.id, vehicles.vehicleClassId))
    .where(and(eq(vehicles.id, id), eq(vehicles.orgId, ctx.orgId)))
    .limit(1);
  if (!row || !canAccessLocation(ctx, row.c?.locationId)) notFound();
  const { v, c, fleet, cls } = row;

  const [jbs, ests, wars, appts, classes, TZ] = await Promise.all([
    db.select({ j: jobs, film: filmProducts.name }).from(jobs).leftJoin(filmProducts, eq(filmProducts.id, jobs.filmProductId)).where(and(eq(jobs.vehicleId, v.id), eq(jobs.orgId, ctx.orgId))).orderBy(desc(jobs.createdAt)),
    db.select().from(estimates).where(and(eq(estimates.vehicleId, v.id), eq(estimates.orgId, ctx.orgId))).orderBy(desc(estimates.createdAt)),
    db.select().from(warranties).where(and(eq(warranties.vehicleId, v.id), eq(warranties.orgId, ctx.orgId))).orderBy(desc(warranties.createdAt)),
    db.select().from(appointments).where(and(eq(appointments.vehicleId, v.id), eq(appointments.orgId, ctx.orgId))).orderBy(desc(appointments.startsAt)).limit(20),
    db.select().from(vehicleClasses).where(eq(vehicleClasses.orgId, ctx.orgId)).orderBy(asc(vehicleClasses.position)),
    orgTimezone(db, ctx.orgId),
  ]);
  const canEdit = can(ctx, "customers.update");
  const spent = jbs.filter(({ j }) => !["cancelled"].includes(j.status)).reduce((s, { j }) => s + j.priceTotalCents, 0);
  const lastDone = jbs.find(({ j }) => j.completedAt)?.j.completedAt ?? null;
  const activeWarranty = wars.find((w) => w.status === "active");
  const label = vehicleLabel(v);

  const tabs = [
    { key: "history", label: "Service history", count: jbs.length + ests.length + wars.length },
    { key: "appointments", label: "Appointments", count: appts.length },
    ...(canEdit ? [{ key: "edit", label: "Edit" }] : []),
  ].map((t) => ({ ...t, href: `/admin/vehicles/${v.id}?tab=${t.key}` }));

  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {label}
            {cls ? <Badge>{cls.name}</Badge> : <Badge tone="warning">Unclassified</Badge>}
            {fleet ? <Badge tone="info">{fleet.type === "dealership" ? "Dealer stock" : "Fleet unit"}</Badge> : null}
            {v.isSample ? <Badge tone="warning">Sample</Badge> : null}
          </span>
        }
        description={[v.color, v.unitNumber ? `Unit ${v.unitNumber}` : null, v.plate ? `Plate ${v.plate}` : null].filter(Boolean).join(" · ") || undefined}
        breadcrumbs={[{ label: "Vehicles", href: "/admin/vehicles" }, { label }]}
        actions={
          <>
            {c && can(ctx, "estimates.create") ? (
              <LinkButton href={`/admin/estimates/new?customerId=${c.id}&vehicleId=${v.id}`} size="sm">
                <Plus className="size-4" aria-hidden /> Estimate
              </LinkButton>
            ) : null}
            {c && can(ctx, "calendar.create") ? (
              <LinkButton href={`/admin/calendar/new?customerId=${c.id}&vehicleId=${v.id}`} size="sm" variant="outline">
                Book appointment
              </LinkButton>
            ) : null}
            {canEdit ? <ReassignDialog vehicleId={v.id} currentOwnerId={v.customerId} /> : null}
          </>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Jobs" value={jbs.length} hint={lastDone ? `Last completed ${formatInTz(lastDone, TZ, "date")}` : "No completed work"} />
        <Stat label="Work value" value={formatCents(spent)} hint="All non-cancelled jobs" />
        <Stat label="Estimates" value={ests.length} hint={`${ests.filter((e) => ["sent", "viewed"].includes(e.status)).length} awaiting decision`} />
        <Stat label="Warranty" value={activeWarranty ? "Active" : wars.length ? "Expired / void" : "None"} hint={activeWarranty ? `${activeWarranty.number} · ${activeWarranty.expiresOn ? `expires ${activeWarranty.expiresOn}` : "per terms"}` : undefined} />
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Vehicle details" />
          <CardBody>
            <DefinitionList
              items={[
                { label: "Year / make / model", value: [v.year, v.make, v.model].filter(Boolean).join(" ") },
                { label: "Trim / body", value: [v.trim, v.bodyStyle].filter(Boolean).join(" · ") || "—" },
                { label: "Vehicle class", value: cls?.name ?? "Unclassified — set a class so pricing is accurate" },
                { label: "Doors", value: v.doors ?? "—" },
                { label: "VIN", value: v.vin ? <span className="font-mono">{v.vin}</span> : "—" },
                { label: "Plate", value: v.plate ? <span className="font-mono">{v.plate}</span> : "—" },
                { label: "Existing tint", value: v.existingTint ?? "—" },
                { label: "Added", value: formatInTz(v.createdAt, TZ, "date") },
                { label: "Notes", value: v.notes ?? "—" },
              ]}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Owner" />
          <CardBody className="space-y-3 text-sm">
            {c ? (
              <div>
                <Link href={`/admin/customers/${c.id}`} className="font-semibold hover:underline">
                  {customerName(c)}
                </Link>
                <p className="text-muted">{c.email ?? "No email"}</p>
                <p className="text-muted">{formatPhone(c.phone) || "No phone"}</p>
              </div>
            ) : (
              <p className="text-muted">No owner on file.</p>
            )}
            {fleet ? (
              <div className="rounded-lg bg-surface-2 p-3">
                <p className="text-xs text-muted">Account</p>
                <Link href={`/admin/fleet/${fleet.id}`} className="font-medium hover:underline">
                  {fleet.name}
                </Link>
                <p className="text-xs text-muted">
                  {fleet.discountBps ? `${fleet.discountBps / 100}% account discount · ` : ""}Net {fleet.paymentTermsDays}
                </p>
              </div>
            ) : null}
          </CardBody>
        </Card>
      </div>

      <Tabs tabs={tabs} active={tab} />

      {tab === "history" ? (
        <div className="space-y-6">
          <Card>
            <CardHeader title="Jobs" />
            <DataTable
              className="rounded-none border-0"
              rows={jbs}
              rowKey={(r) => r.j.id}
              rowHref={(r) => `/admin/jobs/${r.j.id}`}
              empty={<p className="px-5 py-6 text-sm text-muted">No jobs for this vehicle yet.</p>}
              columns={[
                { key: "n", header: "Job", cell: (r) => r.j.number },
                { key: "t", header: "Work", cell: (r) => <span className="text-sm">{r.j.coverage.length ? r.j.coverage.map(coverageLabel).join(", ") : r.j.title}</span> },
                { key: "f", header: "Film", cell: (r) => <span className="text-xs">{r.film ?? "—"}{r.j.vlt ? ` · ${r.j.vlt}%` : ""}</span> },
                { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.j.status} /> },
                { key: "d", header: "Date", cell: (r) => <span className="text-xs text-muted">{formatInTz(r.j.completedAt ?? r.j.scheduledStart ?? r.j.createdAt, TZ, "date")}</span> },
                { key: "p", header: "Price", className: "tabular text-right", headerClassName: "text-right", cell: (r) => formatCents(r.j.priceTotalCents) },
              ]}
            />
          </Card>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader title="Estimates" />
              <DataTable
                className="rounded-none border-0"
                rows={ests}
                rowKey={(e) => e.id}
                rowHref={(e) => `/admin/estimates/${e.id}`}
                empty={<p className="px-5 py-6 text-sm text-muted">No estimates.</p>}
                columns={[
                  { key: "n", header: "Number", cell: (e) => e.number },
                  { key: "s", header: "Status", cell: (e) => <StatusBadge status={e.status} /> },
                  { key: "t", header: "Total", className: "tabular text-right", headerClassName: "text-right", cell: (e) => formatCents(e.totalCents) },
                  { key: "d", header: "Created", cell: (e) => <span className="text-xs text-muted">{relativeTime(e.createdAt)}</span> },
                ]}
              />
            </Card>
            <Card>
              <CardHeader title="Warranties" />
              <DataTable
                className="rounded-none border-0"
                rows={wars}
                rowKey={(w) => w.id}
                rowHref={(w) => `/admin/warranties/${w.id}`}
                empty={<p className="px-5 py-6 text-sm text-muted">No warranties.</p>}
                columns={[
                  { key: "n", header: "Number", cell: (w) => w.number },
                  { key: "f", header: "Film", cell: (w) => <span className="text-xs">{w.productSeries ?? w.filmType ?? "—"}{w.vlt ? ` ${w.vlt}%` : ""}</span> },
                  { key: "i", header: "Installed", cell: (w) => <span className="text-xs">{w.installedOn}</span> },
                  { key: "s", header: "Status", cell: (w) => <StatusBadge status={w.status} /> },
                ]}
              />
            </Card>
          </div>
        </div>
      ) : null}

      {tab === "appointments" ? (
        <Card>
          <CardHeader title="Appointments" />
          <DataTable
            className="rounded-none border-0"
            rows={appts}
            rowKey={(a) => a.id}
            empty={<p className="px-5 py-6 text-sm text-muted">No appointments for this vehicle.</p>}
            columns={[
              { key: "w", header: "When", cell: (a) => formatInTz(a.startsAt, TZ) },
              { key: "t", header: "Title", cell: (a) => a.title },
              { key: "k", header: "Kind", cell: (a) => <Badge>{a.kind.replace(/_/g, " ")}</Badge> },
              { key: "s", header: "Status", cell: (a) => <StatusBadge status={a.status} /> },
            ]}
          />
        </Card>
      ) : null}

      {tab === "edit" && canEdit ? (
        <Card className="max-w-3xl">
          <CardBody>
            <VehicleEditForm vehicle={v} classes={classes.map((k) => ({ id: k.id, name: k.name }))} />
          </CardBody>
        </Card>
      ) : null}
    </>
  );
}
