import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { inspectionTemplates } from "@/lib/db/schema";
import { Card, CardBody, CardHeader, Badge, EmptyState, Alert } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { ChecklistEditor } from "@/components/settings/checklist-editor";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Installation workflow" };

export default async function WorkflowSettingsPage() {
  const { ctx, section, canEdit } = await requireSection("workflow");
  const db = await getDb();
  const list = await db.select().from(inspectionTemplates).where(eq(inspectionTemplates.orgId, ctx.orgId)).orderBy(asc(inspectionTemplates.appliesTo), asc(inspectionTemplates.kind), asc(inspectionTemplates.name));
  return (
    <SectionHeader
      section={section}
      canEdit={canEdit}
      actions={
        canEdit ? (
          <Dialog trigger={<><Plus className="size-4" aria-hidden /> New checklist</>} title="New inspection checklist" size="lg" triggerVariant="primary">
            <ChecklistEditor />
          </Dialog>
        ) : null
      }
    >
      <Alert tone="info" className="mb-4">
        Installers complete these checklists in the installer app. A job cannot be marked complete until every required quality item passes (or a manager records an override with a reason).
      </Alert>
      {list.length === 0 ? (
        <EmptyState title="No checklists yet" />
      ) : (
        <div className="space-y-4">
          {list.map((t) => (
            <Card key={t.id}>
              <CardHeader
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    {t.name}
                    <Badge tone={t.kind === "qc" ? "brand" : "info"}>{t.kind === "qc" ? "Quality inspection" : "Check-in"}</Badge>
                    <Badge>{t.appliesTo === "automotive" ? "Automotive" : "Residential / commercial"}</Badge>
                    {!t.isActive ? <Badge tone="warning">Inactive</Badge> : null}
                  </span>
                }
                description={`${t.items.length} item${t.items.length === 1 ? "" : "s"} · ${t.items.filter((i) => i.required).length} required`}
              />
              <CardBody>
                <details>
                  <summary className="cursor-pointer text-sm font-medium">{canEdit ? "Edit checklist" : "View items"}</summary>
                  <div className="mt-4">
                    <ChecklistEditor template={t} disabled={!canEdit} />
                  </div>
                </details>
              </CardBody>
            </Card>
          ))}
        </div>
      )}
    </SectionHeader>
  );
}
