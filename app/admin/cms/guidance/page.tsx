import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { tintLawGuidance } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { Card, CardHeader, DataTable, Badge, EmptyState, Alert } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { ActionButton } from "@/components/settings/action-button";
import { GuidanceForm } from "@/components/cms/forms";
import { formatInTz } from "@/lib/dates";
import { deleteGuidance } from "../actions";

export const metadata: Metadata = { title: "Tint guidance" };

const pct = (v: number | null) => (v === null ? "—" : `${v}%`);

export default async function CmsGuidancePage() {
  const ctx = await requireStaff("cms.view");
  const db = await getDb();
  const tz = (await getSetting(db, ctx.orgId, "regional")).timezone;
  const rows = await db.select().from(tintLawGuidance).where(eq(tintLawGuidance.orgId, ctx.orgId)).orderBy(asc(tintLawGuidance.jurisdiction));
  const canPublish = can(ctx, "cms.approve");
  return (
    <div className="space-y-4">
      <Alert tone="danger" title="Legal limits must be verified by the business">
        This software does not supply tint laws. Publish guidance only after a named person has checked the official source and its effective date. Vehicle owners remain responsible for compliance; medical exemptions and local enforcement vary.
      </Alert>
      <Card>
        <CardHeader
          title="Tint law guidance"
          description="Shown on the website and in quotes only when published."
          actions={
            can(ctx, "cms.create") ? (
              <Dialog trigger={<><Plus className="size-4" aria-hidden /> Add jurisdiction</>} title="Add tint guidance" triggerVariant="primary" size="lg">
                <GuidanceForm canPublish={canPublish} />
              </Dialog>
            ) : null
          }
        />
        <DataTable
          className="rounded-none border-0"
          rows={rows}
          rowKey={(g) => g.id}
          empty={<EmptyState title="No guidance yet" />}
          columns={[
            { key: "j", header: "Jurisdiction", cell: (g) => <div className="max-w-sm"><p className="font-medium">{g.jurisdiction}</p><p className="line-clamp-2 text-xs text-muted">{g.summary}</p></div> },
            { key: "v", header: "Front / rear / back", className: "tabular", cell: (g) => <span className="text-xs">{pct(g.frontSideVlt)} / {pct(g.rearSideVlt)} / {pct(g.rearWindowVlt)}</span> },
            {
              key: "src",
              header: "Source",
              cell: (g) => (
                <div className="text-xs">
                  {g.sourceUrl ? <a className="underline" href={g.sourceUrl} target="_blank" rel="noopener noreferrer">Official source</a> : <span className="text-warning">No source</span>}
                  <p className="text-muted">{g.effectiveOn ? `Effective ${g.effectiveOn}` : "No effective date"}</p>
                  <p className="text-muted">{g.verifiedBy ? `Verified by ${g.verifiedBy}${g.verifiedAt ? ` · ${formatInTz(g.verifiedAt, tz, "date")}` : ""}` : "Not verified"}</p>
                </div>
              ),
            },
            { key: "s", header: "Status", cell: (g) => (g.status === "published" ? <Badge tone="success">Published</Badge> : <Badge>Draft</Badge>) },
            {
              key: "x",
              header: "",
              className: "text-right",
              cell: (g) => (
                <span className="flex justify-end gap-2">
                  {can(ctx, "cms.update") ? (
                    <Dialog trigger="Edit" title={`Edit ${g.jurisdiction}`} triggerSize="xs" size="lg">
                      <GuidanceForm g={g} canPublish={canPublish} />
                    </Dialog>
                  ) : null}
                  {can(ctx, "cms.delete") ? (
                    <ActionButton action={deleteGuidance} fields={{ id: g.id }} variant="ghost" confirm={`Delete guidance for ${g.jurisdiction}?`}>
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
