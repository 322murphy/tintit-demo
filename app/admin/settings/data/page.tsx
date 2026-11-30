import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { Download, Upload } from "lucide-react";
import { getDb } from "@/lib/db";
import { dataJobs, users } from "@/lib/db/schema";
import { getSetting } from "@/lib/settings";
import { Card, CardBody, CardHeader, DataTable, StatusBadge, EmptyState, Alert } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { formatInTz } from "@/lib/dates";
import { isOwner } from "@/lib/services/settings-admin";
import { titleCase } from "@/lib/utils";
import { EXPORT_ENTITIES } from "./entities";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Data import & export" };

export default async function DataSettingsPage() {
  const { ctx, section, canEdit } = await requireSection("data");
  const db = await getDb();
  const tz = (await getSetting(db, ctx.orgId, "regional")).timezone;
  const owner = isOwner(ctx);
  const history = await db.select({ j: dataJobs, name: users.name }).from(dataJobs).leftJoin(users, eq(users.id, dataJobs.createdBy)).where(eq(dataJobs.orgId, ctx.orgId)).orderBy(desc(dataJobs.createdAt)).limit(25);
  return (
    <SectionHeader section={section} canEdit={canEdit}>
      <div className="space-y-6">
        <Card>
          <CardHeader title="Export" description="Full, org-scoped downloads. Every export is recorded in the audit log." />
          <CardBody>
            {!owner ? (
              <Alert tone="info">Full data exports are limited to the business owner. Module exports (e.g. Customers → Export CSV) remain available to roles with the export permission.</Alert>
            ) : (
              <ul className="divide-y divide-border">
                {EXPORT_ENTITIES.map((e) => (
                  <li key={e.key} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <span className="text-sm font-medium">{e.label}</span>
                    <span className="flex gap-2">
                      <a className="inline-flex h-7 items-center gap-1 rounded-lg border border-border-strong px-2.5 text-xs font-semibold hover:bg-surface-2" href={`/admin/settings/data/export?entity=${e.key}&format=csv`}>
                        <Download className="size-3.5" aria-hidden /> CSV
                      </a>
                      <a className="inline-flex h-7 items-center gap-1 rounded-lg border border-border-strong px-2.5 text-xs font-semibold hover:bg-surface-2" href={`/admin/settings/data/export?entity=${e.key}&format=json`}>
                        <Download className="size-3.5" aria-hidden /> JSON
                      </a>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Import" description="Bring customers in from a spreadsheet with duplicate checks and a dry-run preview." />
          <CardBody className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">Customer imports validate every row and never overwrite existing records without a match on email or phone.</p>
            <LinkButton href="/admin/customers/import" size="sm" variant="outline">
              <Upload className="size-4" aria-hidden /> Import customers
            </LinkButton>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="History" />
          <DataTable
            className="rounded-none border-0"
            rows={history}
            rowKey={(r) => r.j.id}
            empty={<EmptyState title="No imports or exports yet" />}
            columns={[
              { key: "w", header: "When", cell: (r) => <span className="text-xs">{formatInTz(r.j.createdAt, tz)}</span> },
              { key: "k", header: "Type", cell: (r) => titleCase(r.j.kind) },
              { key: "e", header: "Entity", cell: (r) => titleCase(r.j.entity) },
              { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.j.status} /> },
              { key: "n", header: "Rows", className: "tabular", cell: (r) => `${r.j.rowsOk}/${r.j.rowsTotal}` },
              { key: "u", header: "By", cell: (r) => r.name ?? "—" },
            ]}
          />
        </Card>
      </div>
    </SectionHeader>
  );
}
