import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, desc, eq } from "drizzle-orm";
import { AlertTriangle, CalendarPlus, FileText, Ruler } from "lucide-react";
import { getDb } from "@/lib/db";
import { appointments, customers, estimates, leads, properties, propertyWindows } from "@/lib/db/schema";
import { requireStaff, can, canAccessLocation } from "@/lib/auth/session";
import { getLocations, orgTimezone } from "@/lib/services/core";
import { listFilms } from "@/lib/services/catalog";
import { Alert, Badge, Card, CardBody, CardHeader, DataTable, DefinitionList, EmptyState, PageHeader, Stat, StatusBadge, Tabs } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { LinkButton } from "@/components/ui/button";
import { ProposalForm } from "@/components/crm/proposal-form";
import { formatCents } from "@/lib/money";
import { formatInTz, relativeTime } from "@/lib/dates";
import { customerName, formatPhone, titleCase } from "@/lib/utils";
import { GLASS_TYPE_LABELS, REVIEW_GLASS_TYPES } from "@/lib/pricing/architectural";
import { FILM_TECHNOLOGY_LABELS } from "@/lib/catalog/coverage";
import { PropertyForm } from "../property-form";
import { AddWindowDialog, DeleteWindowButton, EditWindowDialog } from "./window-forms";

const isUuid = (s: string) => /^[0-9a-f-]{36}$/i.test(s);
const ACCESS_LABEL: Record<string, string> = { none: "Floor level", ladder: "Ladder", lift: "Lift", scaffold: "Scaffold" };

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  if (!isUuid(id)) return { title: "Property" };
  const db = await getDb();
  const [p] = await db.select({ name: properties.name }).from(properties).where(eq(properties.id, id)).limit(1);
  return { title: p?.name ?? "Property" };
}

export default async function PropertyPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireStaff("customers.view");
  const { id } = await params;
  const { tab = "windows" } = await searchParams;
  if (!isUuid(id)) notFound();
  const db = await getDb();
  const [row] = await db.select({ p: properties, c: customers }).from(properties).innerJoin(customers, eq(customers.id, properties.customerId)).where(and(eq(properties.id, id), eq(properties.orgId, ctx.orgId))).limit(1);
  if (!row || !canAccessLocation(ctx, row.c.locationId)) notFound();
  const { p, c } = row;

  const [wins, ests, appts, films, TZ, openLead] = await Promise.all([
    db.select().from(propertyWindows).where(eq(propertyWindows.propertyId, p.id)).orderBy(asc(propertyWindows.building), asc(propertyWindows.floor), asc(propertyWindows.room), asc(propertyWindows.createdAt)),
    db.select().from(estimates).where(and(eq(estimates.propertyId, p.id), eq(estimates.orgId, ctx.orgId))).orderBy(desc(estimates.createdAt)),
    db.select().from(appointments).where(and(eq(appointments.propertyId, p.id), eq(appointments.orgId, ctx.orgId))).orderBy(desc(appointments.startsAt)).limit(20),
    listFilms(db, ctx.orgId, "architectural"),
    orgTimezone(db, ctx.orgId),
    db.select({ id: leads.id }).from(leads).where(and(eq(leads.orgId, ctx.orgId), eq(leads.customerId, c.id), eq(leads.status, "open"))).orderBy(desc(leads.createdAt)).limit(1),
  ]);
  const canEdit = can(ctx, "customers.update");
  const canPropose = can(ctx, "estimates.create");
  const locations = canPropose ? await getLocations(db, ctx.orgId, { activeOnly: true, ids: ctx.locationIds }) : [];

  const rows = wins.map((w) => {
    const sqftEach = (w.widthIn * w.heightIn) / 144;
    return { w, sqftEach, sqft: sqftEach * w.quantity, review: REVIEW_GLASS_TYPES[w.glassType] ?? null, oversize: sqftEach > 100 };
  });
  const totalSqft = rows.reduce((s, r) => s + r.sqft, 0);
  const totalPanes = rows.reduce((s, r) => s + r.w.quantity, 0);
  const warnings = Array.from(new Set(rows.flatMap((r) => [r.review, r.oversize ? `${r.w.room}${r.w.label ? ` (${r.w.label})` : ""}: pane over 100 sq ft needs a thermal-stress review.` : null]).filter(Boolean) as string[]));
  const byFloor = new Map<string, number>();
  for (const r of rows) {
    const k = [r.w.building, r.w.floor ? `Floor ${r.w.floor}` : null].filter(Boolean).join(" · ") || "Unspecified";
    byFloor.set(k, (byFloor.get(k) ?? 0) + r.sqft);
  }
  const access = Array.from(new Set(wins.map((w) => w.accessRequirement).filter((a) => a !== "none")));
  const tabs = [
    { key: "windows", label: "Window measurements", count: totalPanes },
    { key: "proposals", label: "Proposals", count: ests.length },
    { key: "visits", label: "Site visits", count: appts.length },
    ...(canEdit ? [{ key: "edit", label: "Edit" }] : []),
  ].map((t) => ({ ...t, href: `/admin/properties/${p.id}?tab=${t.key}` }));

  const proposalDialog =
    canPropose && wins.length ? (
      <Dialog
        size="lg"
        title="Create proposal"
        description={`Prices every recorded window at ${p.name} for each film you choose.`}
        triggerVariant="primary"
        trigger={
          <>
            <FileText className="size-4" aria-hidden /> Create proposal
          </>
        }
      >
        <ProposalForm
          customerId={c.id}
          properties={[{ id: p.id, name: p.name, windows: totalPanes, sqft: totalSqft }]}
          defaultPropertyId={p.id}
          films={films.map((f) => ({ id: f.id, name: f.name, technology: FILM_TECHNOLOGY_LABELS[f.technology] ?? f.technology, warranty: f.warrantyLabel }))}
          locations={locations.map((l) => ({ id: l.id, name: l.name }))}
          defaultLocationId={c.locationId}
          leadId={openLead[0]?.id ?? null}
        />
      </Dialog>
    ) : null;

  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {p.name}
            <Badge tone={p.kind === "commercial" ? "info" : "neutral"}>{titleCase(p.kind)}</Badge>
            {p.isSample ? <Badge tone="warning">Sample</Badge> : null}
          </span>
        }
        description={[p.addressLine1, p.city, p.state, p.postalCode].filter(Boolean).join(", ") || undefined}
        breadcrumbs={[{ label: "Properties", href: "/admin/properties" }, { label: p.name }]}
        actions={
          <>
            {proposalDialog}
            {can(ctx, "calendar.create") ? (
              <LinkButton href={`/admin/calendar/new?customerId=${c.id}&propertyId=${p.id}&kind=site_inspection`} size="sm" variant="outline">
                <CalendarPlus className="size-4" aria-hidden /> Schedule site inspection
              </LinkButton>
            ) : null}
          </>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Total glass" value={`${totalSqft.toFixed(1)} sq ft`} hint={`${totalPanes} panes · ${wins.length} rows`} />
        <Stat label="Buildings / floors" value={`${p.buildings} / ${p.floors}`} hint={access.length ? `Access: ${access.map((a) => ACCESS_LABEL[a]).join(", ")}` : "Floor-level access"} />
        <Stat label="Review flags" value={warnings.length} hint={warnings.length ? "See glass compatibility" : "No compatibility flags"} />
        <Stat label="Proposals" value={ests.length} hint={ests[0] ? `Latest ${ests[0].number} · ${formatCents(ests[0].totalCents)}` : "None yet"} />
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Site details" />
          <CardBody>
            <DefinitionList
              items={[
                { label: "Access notes", value: p.accessNotes ?? "—" },
                { label: "Internal notes", value: p.notes ?? "—" },
                { label: "Area by floor", value: byFloor.size ? Array.from(byFloor, ([k, v]) => `${k}: ${v.toFixed(1)} sq ft`).join(" · ") : "—" },
                { label: "Added", value: formatInTz(p.createdAt, TZ, "date") },
              ]}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Customer" />
          <CardBody className="text-sm">
            <Link href={`/admin/customers/${c.id}`} className="font-semibold hover:underline">
              {customerName(c)}
            </Link>
            <p className="text-muted">{c.email ?? "No email"}</p>
            <p className="text-muted">{formatPhone(c.phone) || "No phone"}</p>
          </CardBody>
        </Card>
      </div>

      <Tabs tabs={tabs} active={tab} />

      {tab === "windows" ? (
        <div className="space-y-4">
          {warnings.length ? (
            <Alert tone="warning" title="Glass compatibility review required">
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
              <p className="mt-1 text-xs">Proposals for this property are flagged for review until a specialist confirms film/glass compatibility.</p>
            </Alert>
          ) : null}
          <Card>
            <CardHeader title="Window measurements" description="Width × height of the visible glass, in inches." actions={canEdit ? <AddWindowDialog propertyId={p.id} /> : null} />
            {rows.length === 0 ? (
              <CardBody>
                <EmptyState icon={Ruler} title="No windows measured" description="Add each window (or group of identical windows) to price an architectural proposal." action={canEdit ? <AddWindowDialog propertyId={p.id} /> : null} />
              </CardBody>
            ) : (
              <div className="overflow-x-auto scroll-thin">
                <table className="w-full min-w-[980px] text-left text-sm">
                  <thead className="border-b border-border bg-surface-2 text-xs uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Location</th>
                      <th className="px-4 py-2.5 font-medium">Room / label</th>
                      <th className="px-4 py-2.5 text-right font-medium">W × H (in)</th>
                      <th className="px-4 py-2.5 text-right font-medium">Qty</th>
                      <th className="px-4 py-2.5 text-right font-medium">Sq ft</th>
                      <th className="px-4 py-2.5 font-medium">Glass</th>
                      <th className="px-4 py-2.5 font-medium">Facing</th>
                      <th className="px-4 py-2.5 font-medium">Existing film</th>
                      <th className="px-4 py-2.5 font-medium">Condition</th>
                      <th className="px-4 py-2.5 font-medium">Access</th>
                      {canEdit ? <th className="px-4 py-2.5 font-medium"><span className="sr-only">Actions</span></th> : null}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {rows.map(({ w, sqft, sqftEach, review, oversize }) => (
                      <tr key={w.id} className="align-middle">
                        <td className="px-4 py-2.5 text-xs text-muted">{[w.building, w.floor ? `Floor ${w.floor}` : null].filter(Boolean).join(" · ") || "—"}</td>
                        <td className="px-4 py-2.5">
                          <span className="font-medium">{w.room}</span>
                          {w.label ? <span className="block text-xs text-muted">{w.label}</span> : null}
                        </td>
                        <td className="tabular px-4 py-2.5 text-right">
                          {w.widthIn} × {w.heightIn}
                        </td>
                        <td className="tabular px-4 py-2.5 text-right">{w.quantity}</td>
                        <td className="tabular px-4 py-2.5 text-right">
                          {sqft.toFixed(1)}
                          {w.quantity > 1 ? <span className="block text-xs text-faint">{sqftEach.toFixed(1)} ea</span> : null}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="inline-flex items-center gap-1">
                            {GLASS_TYPE_LABELS[w.glassType] ?? w.glassType}
                            {review || oversize ? (
                              <span title={[review, oversize ? "Pane over 100 sq ft" : null].filter(Boolean).join(" ")} className="text-warning">
                                <AlertTriangle className="size-3.5" aria-label="Needs review" />
                              </span>
                            ) : null}
                          </span>
                        </td>
                        <td className="px-4 py-2.5">{w.orientation ?? "—"}</td>
                        <td className="px-4 py-2.5">{w.existingFilm ? <Badge tone="warning">Remove</Badge> : <span className="text-faint">No</span>}</td>
                        <td className="px-4 py-2.5 text-xs">{w.condition ?? "—"}</td>
                        <td className="px-4 py-2.5 text-xs">{ACCESS_LABEL[w.accessRequirement]}</td>
                        {canEdit ? (
                          <td className="px-2 py-2.5">
                            <div className="flex items-center justify-end gap-1">
                              <EditWindowDialog propertyId={p.id} w={{ ...w }} />
                              <DeleteWindowButton propertyId={p.id} id={w.id} label={`${w.room}${w.label ? ` (${w.label})` : ""}`} />
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t-2 border-border bg-surface-2 text-sm font-semibold">
                    <tr>
                      <td className="px-4 py-2.5" colSpan={3}>
                        Totals
                      </td>
                      <td className="tabular px-4 py-2.5 text-right">{totalPanes}</td>
                      <td className="tabular px-4 py-2.5 text-right">{totalSqft.toFixed(1)}</td>
                      <td colSpan={canEdit ? 6 : 5} className="px-4 py-2.5 text-xs font-normal text-muted">
                        {wins.filter((w) => w.existingFilm).length ? `${wins.filter((w) => w.existingFilm).reduce((s, w) => s + w.quantity, 0)} panes need film removal` : ""}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </Card>
          {canPropose && !wins.length ? <p className="text-sm text-muted">Add measurements to enable “Create proposal”.</p> : null}
        </div>
      ) : null}

      {tab === "proposals" ? (
        <Card>
          <CardHeader title="Proposals" actions={proposalDialog} />
          <DataTable
            className="rounded-none border-0"
            rows={ests}
            rowKey={(e) => e.id}
            rowHref={(e) => `/admin/estimates/${e.id}`}
            empty={<p className="px-5 py-6 text-sm text-muted">No proposals yet.</p>}
            columns={[
              { key: "n", header: "Number", cell: (e) => e.number },
              { key: "t", header: "Title", cell: (e) => e.title },
              { key: "s", header: "Status", cell: (e) => <span className="flex gap-1"><StatusBadge status={e.status} />{e.requiresReview ? <Badge tone="warning">Review</Badge> : null}</span> },
              { key: "tot", header: "Total", className: "tabular text-right", headerClassName: "text-right", cell: (e) => formatCents(e.totalCents) },
              { key: "d", header: "Created", cell: (e) => <span className="text-xs text-muted">{relativeTime(e.createdAt)}</span> },
            ]}
          />
        </Card>
      ) : null}

      {tab === "visits" ? (
        <Card>
          <CardHeader
            title="Site visits & installs"
            actions={
              can(ctx, "calendar.create") ? (
                <LinkButton href={`/admin/calendar/new?customerId=${c.id}&propertyId=${p.id}&kind=site_inspection`} size="sm" variant="outline">
                  Schedule site inspection
                </LinkButton>
              ) : null
            }
          />
          <DataTable
            className="rounded-none border-0"
            rows={appts}
            rowKey={(a) => a.id}
            empty={<p className="px-5 py-6 text-sm text-muted">No visits scheduled.</p>}
            columns={[
              { key: "w", header: "When", cell: (a) => formatInTz(a.startsAt, TZ) },
              { key: "k", header: "Kind", cell: (a) => <Badge>{titleCase(a.kind)}</Badge> },
              { key: "t", header: "Title", cell: (a) => a.title },
              { key: "s", header: "Status", cell: (a) => <StatusBadge status={a.status} /> },
            ]}
          />
        </Card>
      ) : null}

      {tab === "edit" && canEdit ? (
        <Card className="max-w-3xl">
          <CardBody>
            <PropertyForm property={p} />
          </CardBody>
        </Card>
      ) : null}
    </>
  );
}
