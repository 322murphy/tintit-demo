import type { Metadata } from "next";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { savedViews, users } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { Card, CardHeader, DataTable, EmptyState } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { ActionButton } from "@/components/settings/action-button";
import { audiencePreview } from "@/lib/services/marketing";
import { getLocations } from "@/lib/services/core";
import { relativeTime } from "@/lib/dates";
import { describeSegment, normalizeSegment } from "../constants";
import { deleteContactList } from "../actions";

export const metadata: Metadata = { title: "Contact lists" };

export default async function MarketingListsPage() {
  const ctx = await requireStaff("marketing.view");
  const db = await getDb();
  const views = await db.select({ v: savedViews, by: users.name }).from(savedViews).leftJoin(users, eq(users.id, savedViews.userId)).where(and(eq(savedViews.orgId, ctx.orgId), eq(savedViews.module, "marketing"))).orderBy(desc(savedViews.createdAt));
  const locs = await getLocations(db, ctx.orgId);
  const rows = [];
  for (const { v, by } of views) {
    let seg = {};
    try {
      seg = normalizeSegment(JSON.parse(v.query));
    } catch {
      seg = {};
    }
    const [email, sms] = await Promise.all([audiencePreview(db, ctx.orgId, "email", seg, 0), audiencePreview(db, ctx.orgId, "sms", seg, 0)]);
    rows.push({ v, by, seg, matched: email.matched, email: email.eligible, sms: sms.eligible });
  }
  return (
    <Card>
      <CardHeader title="Contact lists" description="Saved audiences. Counts are recalculated live with current consent. Save a list from any campaign's audience builder." />
      <DataTable
        className="rounded-none border-0"
        rows={rows}
        rowKey={(r) => r.v.id}
        empty={<EmptyState title="No saved lists" description="Open a campaign, build an audience and choose “Save list”." />}
        columns={[
          { key: "n", header: "List", cell: (r) => <div><p className="font-medium">{r.v.name}</p><p className="text-xs text-muted">{describeSegment(r.seg, (id) => locs.find((l) => l.id === id)?.name)}</p></div> },
          { key: "m", header: "Matched", className: "tabular", cell: (r) => r.matched },
          { key: "e", header: "Email-eligible", className: "tabular", cell: (r) => r.email },
          { key: "s", header: "SMS-eligible", className: "tabular", cell: (r) => r.sms },
          { key: "b", header: "Saved", cell: (r) => <span className="text-xs text-muted">{relativeTime(r.v.createdAt)} · {r.by ?? "—"}</span> },
          {
            key: "a",
            header: "",
            className: "text-right",
            cell: (r) => (
              <span className="flex justify-end gap-2">
                {can(ctx, "marketing.create") ? (
                  <LinkButton href={`/admin/marketing/campaigns/new?list=${r.v.id}`} size="xs" variant="outline">
                    Use in campaign
                  </LinkButton>
                ) : null}
                {can(ctx, "marketing.delete") ? (
                  <ActionButton action={deleteContactList} fields={{ id: r.v.id }} variant="ghost" confirm={`Delete the list “${r.v.name}”?`}>
                    Delete
                  </ActionButton>
                ) : null}
              </span>
            ),
          },
        ]}
      />
    </Card>
  );
}
