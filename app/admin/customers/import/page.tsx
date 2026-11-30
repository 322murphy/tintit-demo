import type { Metadata } from "next";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { dataJobs, users } from "@/lib/db/schema";
import { requireStaff } from "@/lib/auth/session";
import { getLocations, orgTimezone } from "@/lib/services/core";
import { Card, CardBody, CardHeader, DataTable, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { formatInTz } from "@/lib/dates";
import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Import customers" };

export default async function ImportCustomersPage() {
  const ctx = await requireStaff("customers.create");
  const db = await getDb();
  const [locations, jobs, TZ] = await Promise.all([
    getLocations(db, ctx.orgId, { activeOnly: true, ids: ctx.locationIds }),
    db
      .select({ j: dataJobs, by: users.name })
      .from(dataJobs)
      .leftJoin(users, eq(users.id, dataJobs.createdBy))
      .where(and(eq(dataJobs.orgId, ctx.orgId), eq(dataJobs.entity, "customers"), eq(dataJobs.kind, "import")))
      .orderBy(desc(dataJobs.createdAt))
      .limit(10),
    orgTimezone(db, ctx.orgId),
  ]);
  return (
    <>
      <PageHeader
        title="Import customers"
        description="Upload a CSV, map its columns, preview the first rows, then import. Existing customers are matched by phone and email."
        breadcrumbs={[{ label: "Customers", href: "/admin/customers" }, { label: "Import" }]}
      />
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardBody>
            <ImportForm locations={locations.map((l) => ({ id: l.id, name: l.name }))} />
          </CardBody>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Template" description="Column names are matched automatically; you can remap anything." />
            <CardBody>
              <pre className="overflow-x-auto rounded-lg bg-surface-2 p-3 text-xs scroll-thin">
                first_name,last_name,company,email,phone,type,tags,lead_source{"\n"}Jane,Doe,,jane@example.com,512-555-0101,individual,vip|ceramic,referral
              </pre>
              <p className="mt-2 text-xs text-muted">Types: individual, residential, commercial, dealership, fleet, property_manager, contractor, referral_partner. Separate multiple tags with | or ;.</p>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Recent imports" />
            <DataTable
              className="rounded-none border-0"
              rows={jobs}
              rowKey={(r) => r.j.id}
              empty={<p className="px-5 py-6 text-sm text-muted">No imports yet.</p>}
              columns={[
                { key: "f", header: "File", cell: (r) => <span className="text-xs">{r.j.filename ?? "CSV"}<span className="block text-faint">{formatInTz(r.j.createdAt, TZ, "short")} · {r.by ?? "—"}</span></span> },
                { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.j.status === "partial" ? "partial" : r.j.status} /> },
                { key: "n", header: "Rows", className: "tabular text-right", headerClassName: "text-right", cell: (r) => `${r.j.rowsOk}/${r.j.rowsTotal}` },
              ]}
            />
          </Card>
        </div>
      </div>
    </>
  );
}
