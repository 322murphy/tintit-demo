import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { serviceAreas } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { getLocations } from "@/lib/services/core";
import { Card, CardHeader, DataTable, Badge, EmptyState, Alert } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { ActionButton } from "@/components/settings/action-button";
import { ServiceAreaForm } from "@/components/cms/forms";
import { SERVICE_AREA_MIN_CHARS } from "@/lib/services/cms";
import { deleteServiceArea } from "../actions";

export const metadata: Metadata = { title: "Service areas" };

export default async function CmsAreasPage() {
  const ctx = await requireStaff("cms.view");
  const db = await getDb();
  const rows = await db.select().from(serviceAreas).where(eq(serviceAreas.orgId, ctx.orgId)).orderBy(asc(serviceAreas.name));
  const locs = (await getLocations(db, ctx.orgId)).map((l) => ({ id: l.id, name: l.name }));
  const canPublish = can(ctx, "cms.approve");
  return (
    <div className="space-y-4">
      <Alert tone="info" title={`Publishing needs ${SERVICE_AREA_MIN_CHARS}+ characters of unique content`}>
        Near-identical “window tint in [city]” pages are treated as thin, duplicate content and can hurt the whole site&apos;s search ranking. Each published area must have its own description, and duplicates are rejected.
      </Alert>
      <Card>
        <CardHeader
          title="Service areas"
          actions={
            can(ctx, "cms.create") ? (
              <Dialog trigger={<><Plus className="size-4" aria-hidden /> Add area</>} title="Add a service area" triggerVariant="primary" size="lg">
                <ServiceAreaForm locations={locs} minChars={SERVICE_AREA_MIN_CHARS} canPublish={canPublish} />
              </Dialog>
            ) : null
          }
        />
        <DataTable
          className="rounded-none border-0"
          rows={rows}
          rowKey={(a) => a.id}
          empty={<EmptyState title="No service areas" />}
          columns={[
            { key: "n", header: "Area", cell: (a) => <span className="font-medium">{a.name}</span> },
            { key: "s", header: "URL", cell: (a) => <span className="font-mono text-xs">/service-areas/{a.slug}</span> },
            { key: "l", header: "Location", cell: (a) => locs.find((l) => l.id === a.locationId)?.name ?? "—" },
            { key: "c", header: "Content", className: "tabular", cell: (a) => { const n = (a.description ?? "").trim().length; return <span className={n < SERVICE_AREA_MIN_CHARS ? "text-warning" : "text-success"}>{n} chars</span>; } },
            { key: "p", header: "Status", cell: (a) => (a.isPublished ? <Badge tone="success">Published</Badge> : <Badge>Draft</Badge>) },
            {
              key: "x",
              header: "",
              className: "text-right",
              cell: (a) => (
                <span className="flex justify-end gap-2">
                  {can(ctx, "cms.update") ? (
                    <Dialog trigger="Edit" title={`Edit ${a.name}`} triggerSize="xs" size="lg">
                      <ServiceAreaForm area={a} locations={locs} minChars={SERVICE_AREA_MIN_CHARS} canPublish={canPublish} />
                    </Dialog>
                  ) : null}
                  {can(ctx, "cms.delete") ? (
                    <ActionButton action={deleteServiceArea} fields={{ id: a.id }} variant="ghost" confirm={`Delete the ${a.name} area?`}>
                      Delete
                    </ActionButton>
                  ) : null}
                </span>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
