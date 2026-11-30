import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { cmsPages, users } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { Card, CardHeader, DataTable, Badge, EmptyState, StatusBadge } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { NewPageForm } from "@/components/cms/forms";
import { pagePath } from "@/lib/services/cms";
import { formatInTz, relativeTime } from "@/lib/dates";
import { titleCase } from "@/lib/utils";

export const metadata: Metadata = { title: "Website pages" };

const KIND_ORDER: Record<string, number> = { system: 0, service: 1, location: 2, service_area: 3, custom: 4, legal: 5 };

export default async function CmsPagesPage() {
  const ctx = await requireStaff("cms.view");
  const db = await getDb();
  const tz = (await getSetting(db, ctx.orgId, "regional")).timezone;
  const rows = await db.select({ p: cmsPages, editor: users.name }).from(cmsPages).leftJoin(users, eq(users.id, cmsPages.updatedBy)).where(eq(cmsPages.orgId, ctx.orgId)).orderBy(asc(cmsPages.navPosition));
  rows.sort((a, b) => (KIND_ORDER[a.p.kind] ?? 9) - (KIND_ORDER[b.p.kind] ?? 9) || a.p.title.localeCompare(b.p.title));
  return (
    <Card>
      <CardHeader
        title="Pages"
        description={`${rows.filter((r) => r.p.status === "published").length} published · ${rows.filter((r) => r.p.draftSections).length} with unpublished drafts`}
        actions={
          can(ctx, "cms.create") ? (
            <Dialog trigger={<><Plus className="size-4" aria-hidden /> New page</>} title="Create a page" triggerVariant="primary">
              <NewPageForm />
            </Dialog>
          ) : null
        }
      />
      <DataTable
        className="rounded-none border-0"
        rows={rows}
        rowKey={(r) => r.p.id}
        rowHref={(r) => `/admin/cms/pages/${r.p.id}`}
        empty={<EmptyState title="No pages yet" description="Create a page to start building your website." />}
        columns={[
          { key: "t", header: "Title", cell: (r) => <span>{r.p.title}</span> },
          { key: "s", header: "URL", cell: (r) => <span className="font-mono text-xs">{pagePath(r.p.slug)}</span> },
          { key: "k", header: "Type", cell: (r) => <span className="text-xs">{titleCase(r.p.kind)}</span> },
          {
            key: "st",
            header: "Status",
            cell: (r) => (
              <span className="flex flex-wrap gap-1">
                <StatusBadge status={r.p.status} />
                {r.p.draftSections ? <Badge tone="warning">Draft changes</Badge> : null}
                {r.p.requiresLegalReview ? <Badge tone="danger">Legal review</Badge> : null}
                {r.p.showInNav ? <Badge tone="info">In nav</Badge> : null}
              </span>
            ),
          },
          { key: "u", header: "Updated", cell: (r) => <span className="text-xs text-muted" title={formatInTz(r.p.updatedAt, tz)}>{relativeTime(r.p.updatedAt)}{r.editor ? ` · ${r.editor}` : ""}</span> },
        ]}
      />
    </Card>
  );
}
