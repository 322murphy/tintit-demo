import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { redirects } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { Card, CardHeader, CardBody, DataTable, Badge, EmptyState } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { ActionButton } from "@/components/settings/action-button";
import { RedirectForm } from "@/components/cms/forms";
import { deleteRedirect } from "../actions";

export const metadata: Metadata = { title: "Redirects" };

export default async function CmsRedirectsPage() {
  const ctx = await requireStaff("cms.view");
  const db = await getDb();
  const rows = await db.select().from(redirects).where(eq(redirects.orgId, ctx.orgId)).orderBy(asc(redirects.fromPath));
  return (
    <div className="space-y-4">
      {can(ctx, "cms.create") ? (
        <Card>
          <CardHeader title="Add a redirect" description="Send visitors and search engines from an old URL to a new one. App routes like /admin, /api and /portal can't be redirected." />
          <CardBody>
            <RedirectForm />
          </CardBody>
        </Card>
      ) : null}
      <Card>
        <DataTable
          className="rounded-none border-0"
          rows={rows}
          rowKey={(r) => r.id}
          empty={<EmptyState title="No redirects" />}
          columns={[
            { key: "f", header: "From", cell: (r) => <span className="font-mono text-xs">{r.fromPath}</span> },
            { key: "t", header: "To", cell: (r) => <span className="font-mono text-xs">{r.toPath}</span> },
            { key: "c", header: "Type", cell: (r) => <Badge>{r.statusCode}</Badge> },
            { key: "h", header: "Hits", className: "tabular", cell: (r) => r.hits.toLocaleString() },
            { key: "s", header: "Status", cell: (r) => (r.isActive ? <Badge tone="success">Active</Badge> : <Badge>Off</Badge>) },
            {
              key: "a",
              header: "",
              className: "text-right",
              cell: (r) => (
                <span className="flex justify-end gap-2">
                  {can(ctx, "cms.update") ? (
                    <Dialog trigger="Edit" title={`Edit redirect ${r.fromPath}`} triggerSize="xs" size="lg">
                      <RedirectForm r={r} />
                    </Dialog>
                  ) : null}
                  {can(ctx, "cms.delete") ? (
                    <ActionButton action={deleteRedirect} fields={{ id: r.id }} variant="ghost" confirm={`Remove the redirect from ${r.fromPath}?`}>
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
