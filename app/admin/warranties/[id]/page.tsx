import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { ExternalLink } from "lucide-react";
import { getDb } from "@/lib/db";
import { customers, filmProducts, invoices, jobs, locations, properties, users, vehicles, warranties, warrantyClaims } from "@/lib/db/schema";
import { requireStaff, can, canAccessLocation } from "@/lib/auth/session";
import { orgTimezone } from "@/lib/services/core";
import { Alert, Badge, Card, CardBody, CardHeader, DataTable, DefinitionList, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { buttonClass } from "@/components/ui/button";
import { coverageLabel } from "@/lib/catalog/coverage";
import { formatInTz } from "@/lib/dates";
import { customerName, titleCase, vehicleLabel } from "@/lib/utils";
import { RegistrationForm, ScheduleInspectionLink, VoidWarrantyForm } from "../panels";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const db = await getDb();
  const [w] = await db.select({ number: warranties.number }).from(warranties).where(eq(warranties.id, id)).limit(1);
  return { title: w ? `Warranty ${w.number}` : "Warranty" };
}

export default async function WarrantyPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff("warranties.view");
  const { id } = await params;
  const db = await getDb();
  const [w] = await db.select().from(warranties).where(and(eq(warranties.id, id), eq(warranties.orgId, ctx.orgId))).limit(1);
  if (!w || !canAccessLocation(ctx, w.locationId)) notFound();
  const tz = await orgTimezone(db, ctx.orgId);
  const [[c], [v], [p], [job], [inv], [installer], [loc], [film], claims] = await Promise.all([
    db.select().from(customers).where(eq(customers.id, w.customerId)).limit(1),
    w.vehicleId ? db.select().from(vehicles).where(eq(vehicles.id, w.vehicleId)).limit(1) : Promise.resolve([]),
    w.propertyId ? db.select().from(properties).where(eq(properties.id, w.propertyId)).limit(1) : Promise.resolve([]),
    w.jobId ? db.select({ id: jobs.id, number: jobs.number }).from(jobs).where(eq(jobs.id, w.jobId)).limit(1) : Promise.resolve([]),
    w.invoiceId ? db.select({ id: invoices.id, number: invoices.number, status: invoices.status }).from(invoices).where(eq(invoices.id, w.invoiceId)).limit(1) : Promise.resolve([]),
    w.installerId ? db.select({ name: users.name }).from(users).where(eq(users.id, w.installerId)).limit(1) : Promise.resolve([]),
    w.locationId ? db.select({ name: locations.name }).from(locations).where(eq(locations.id, w.locationId)).limit(1) : Promise.resolve([]),
    w.filmProductId ? db.select({ name: filmProducts.name, specVerified: filmProducts.specVerified }).from(filmProducts).where(eq(filmProducts.id, w.filmProductId)).limit(1) : Promise.resolve([]),
    db.select().from(warrantyClaims).where(eq(warrantyClaims.warrantyId, w.id)).orderBy(desc(warrantyClaims.createdAt)),
  ]);
  const canUpdate = can(ctx, "warranties.update");
  const expired = w.expiresOn ? w.expiresOn < new Date().toISOString().slice(0, 10) : false;

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Warranties", href: "/admin/warranties" }, { label: w.number }]}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {w.number}
            <StatusBadge status={w.status} />
            {expired && w.status === "active" ? <Badge tone="warning">Past expiry date</Badge> : null}
            {w.isSample ? <Badge tone="warning">Sample</Badge> : null}
          </span>
        }
        description={
          <span>
            {can(ctx, "customers.view") ? (
              <Link href={`/admin/customers/${c.id}`} className="font-medium text-fg hover:underline">
                {customerName(c)}
              </Link>
            ) : (
              customerName(c)
            )}{" "}
            · {v ? vehicleLabel(v) : (p?.name ?? "—")}
          </span>
        }
        actions={
          <>
            <a href={`/admin/warranties/${w.id}/certificate`} target="_blank" rel="noreferrer" className={buttonClass("primary", "sm")}>
              <ExternalLink className="size-4" aria-hidden /> Open customer certificate
            </a>
            {can(ctx, "calendar.create") ? <ScheduleInspectionLink customerId={c.id} /> : null}
          </>
        }
      />
      {w.status === "void" ? (
        <Alert tone="danger" className="mb-4" title="This warranty is void">
          See the audit log for the reason.
        </Alert>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Certificate" />
            <CardBody>
              <DefinitionList
                items={[
                  { label: "Warranty number", value: w.number },
                  { label: "Installed on", value: w.installedOn },
                  { label: "Coverage term", value: w.durationMonths ? `${w.durationMonths} months` : "Per manufacturer terms" },
                  { label: "Expires", value: w.expiresOn ?? "Per terms (no fixed date)" },
                  { label: "Manufacturer", value: w.manufacturerName ?? "—" },
                  { label: "Product / series", value: [w.productSeries, film && !film.specVerified ? "(specs unverified)" : null].filter(Boolean).join(" ") || "—" },
                  { label: "Film type", value: w.filmType ? titleCase(w.filmType) : "—" },
                  { label: "Shade (VLT)", value: w.vlt ? `${w.vlt}%` : "—" },
                  { label: "Lot number(s)", value: w.lotNumber ?? "Not recorded — record roll usage on the job" },
                  { label: "Installer", value: installer?.name ?? "—" },
                  { label: "Location", value: loc?.name ?? "—" },
                  { label: "Vehicle VIN", value: v?.vin ? <span className="font-mono">{v.vin}</span> : "—" },
                  {
                    label: "Coverage",
                    value: w.coverage.length ? (
                      <span className="flex flex-wrap gap-1">
                        {w.coverage.map((k) => (
                          <Badge key={k}>{coverageLabel(k)}</Badge>
                        ))}
                      </span>
                    ) : (
                      "—"
                    ),
                  },
                  { label: "Job", value: job ? (can(ctx, "jobs.view") ? <Link className="hover:underline" href={`/admin/jobs/${job.id}`}>{job.number}</Link> : job.number) : "—" },
                  { label: "Invoice", value: inv ? <span>{can(ctx, "invoices.view") ? <Link className="hover:underline" href={`/admin/invoices/${inv.id}`}>{inv.number}</Link> : inv.number} <StatusBadge status={inv.status} /></span> : "—" },
                  { label: "Issued", value: formatInTz(w.createdAt, tz) },
                ]}
              />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Terms & exclusions" />
            <CardBody className="space-y-3 text-sm">
              <p className="whitespace-pre-wrap">{w.terms ?? "No terms recorded."}</p>
              {w.exclusions ? <p className="whitespace-pre-wrap text-muted">Exclusions: {w.exclusions}</p> : null}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Claims" />
            <DataTable
              className="rounded-none border-0"
              rows={claims}
              rowKey={(x) => x.id}
              rowHref={(x) => `/admin/warranties/claims/${x.id}`}
              empty={<p className="px-5 py-6 text-sm text-muted">No claims on this warranty.</p>}
              columns={[
                { key: "n", header: "Claim", cell: (x) => x.number },
                { key: "i", header: "Issue", cell: (x) => x.issueType },
                { key: "s", header: "Status", cell: (x) => <StatusBadge status={x.status} /> },
                { key: "d", header: "Submitted", cell: (x) => formatInTz(x.createdAt, tz, "date") },
              ]}
            />
          </Card>
        </div>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Manufacturer registration" description="Record what you've submitted to the manufacturer. The system never registers or claims registration on its own." />
            <CardBody>
              <RegistrationForm warrantyId={w.id} status={w.manufacturerRegistrationStatus} reference={w.manufacturerRegistrationRef} disabled={!canUpdate || w.status === "void"} />
            </CardBody>
          </Card>
          {can(ctx, ["warranties.update", "warranties.approve"]) && w.status !== "void" ? (
            <Card>
              <CardHeader title="Void warranty" description="Requires a reason; audited." />
              <CardBody>
                <VoidWarrantyForm warrantyId={w.id} />
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
