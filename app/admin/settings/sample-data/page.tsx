import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { Card, CardBody, CardHeader, Alert, DataTable } from "@/components/ui/primitives";
import { sampleCounts } from "@/lib/services/sample-data";
import { PurgeSampleForm } from "./purge-form";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Sample data" };

export default async function SampleDataPage() {
  const { ctx, section } = await requireSection("sample-data");
  const db = await getDb();
  const counts = await sampleCounts(db, ctx.orgId);
  return (
    <SectionHeader section={section} canEdit>
      <div className="space-y-6">
        <Alert tone="warning" title="Remove demo records before go-live">
          Sample customers and everything attached to them (vehicles, estimates, jobs, invoices, payments, warranties, messages and activity), plus sample inventory, suppliers, expenses, tasks and website samples are deleted permanently in one transaction. Staff accounts, locations, settings, services, prices and film products are kept so you can edit them.
        </Alert>
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="Will be removed" description={`${counts.total.toLocaleString()} flagged records (plus their child rows)`} />
            <DataTable
              className="rounded-none border-0"
              rows={counts.removed}
              rowKey={(r) => r.label}
              columns={[
                { key: "l", header: "Record type", cell: (r) => r.label },
                { key: "n", header: "Count", className: "tabular text-right", headerClassName: "text-right", cell: (r) => r.count.toLocaleString() },
              ]}
            />
          </Card>
          <div className="space-y-6">
            <Card>
              <CardHeader title="Kept (edit or replace yourself)" />
              <DataTable
                className="rounded-none border-0"
                rows={counts.kept}
                rowKey={(r) => r.label}
                columns={[
                  { key: "l", header: "Record type", cell: (r) => r.label },
                  { key: "n", header: "Count", className: "tabular text-right", headerClassName: "text-right", cell: (r) => r.count.toLocaleString() },
                ]}
              />
            </Card>
            <Card>
              <CardHeader title="Remove all sample data" />
              <CardBody>{counts.total > 0 ? <PurgeSampleForm /> : <p className="text-sm text-muted">There is no sample data left to remove.</p>}</CardBody>
            </Card>
          </div>
        </div>
      </div>
    </SectionHeader>
  );
}
