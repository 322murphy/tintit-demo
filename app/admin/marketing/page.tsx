import type { Metadata } from "next";
import { desc, eq, inArray, sql } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { campaignRecipients, campaigns, users } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { Card, CardHeader, DataTable, Badge, EmptyState, StatusBadge, Stat } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { audiencePreview } from "@/lib/services/marketing";
import { formatCents } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { titleCase } from "@/lib/utils";
import { CAMPAIGN_KINDS } from "./constants";

export const metadata: Metadata = { title: "Marketing" };

export default async function MarketingCampaignsPage() {
  const ctx = await requireStaff("marketing.view");
  const db = await getDb();
  const tz = (await getSetting(db, ctx.orgId, "regional")).timezone;
  const rows = await db.select({ c: campaigns, creator: users.name }).from(campaigns).leftJoin(users, eq(users.id, campaigns.createdBy)).where(eq(campaigns.orgId, ctx.orgId)).orderBy(desc(campaigns.createdAt));
  const ids = rows.map((r) => r.c.id);
  const stats = ids.length
    ? await db
        .select({ id: campaignRecipients.campaignId, total: sql<number>`count(*)::int`, sent: sql<number>`count(*) filter (where ${campaignRecipients.status} = 'sent')::int` })
        .from(campaignRecipients)
        .where(inArray(campaignRecipients.campaignId, ids))
        .groupBy(campaignRecipients.campaignId)
    : [];
  const audience = new Map<string, number>();
  for (const r of rows) {
    if (["draft", "approved", "scheduled"].includes(r.c.status)) audience.set(r.c.id, (await audiencePreview(db, ctx.orgId, r.c.channel, r.c.segment, 0)).eligible);
    else audience.set(r.c.id, stats.find((s) => s.id === r.c.id)?.total ?? 0);
  }
  const sentTotal = stats.reduce((s, r) => s + r.sent, 0);
  const cost = rows.reduce((s, r) => s + r.c.costCents, 0);
  return (
    <>
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Campaigns" value={rows.length} hint={`${rows.filter((r) => r.c.status === "draft").length} drafts`} />
        <Stat label="Awaiting approval" value={rows.filter((r) => r.c.status === "draft").length} />
        <Stat label="Messages delivered" value={sentTotal.toLocaleString()} />
        <Stat label="Recorded cost" value={formatCents(cost)} />
      </div>
      <Card>
        <CardHeader
          title="Campaigns"
          actions={
            can(ctx, "marketing.create") ? (
              <LinkButton href="/admin/marketing/campaigns/new" size="sm">
                <Plus className="size-4" aria-hidden /> New campaign
              </LinkButton>
            ) : null
          }
        />
        <DataTable
          className="rounded-none border-0"
          rows={rows}
          rowKey={(r) => r.c.id}
          rowHref={(r) => `/admin/marketing/campaigns/${r.c.id}`}
          empty={<EmptyState title="No campaigns yet" description="Create a seasonal promotion, a reactivation message or a fleet update — sent only to customers who opted in." />}
          columns={[
            { key: "n", header: "Campaign", cell: (r) => <span>{r.c.name}</span> },
            { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.c.status} /> },
            { key: "ch", header: "Channel", cell: (r) => <Badge tone={r.c.channel === "sms" ? "info" : "neutral"}>{r.c.channel.toUpperCase()}</Badge> },
            { key: "k", header: "Kind", cell: (r) => <span className="text-xs">{CAMPAIGN_KINDS.find((k) => k.value === r.c.kind)?.label ?? titleCase(r.c.kind)}</span> },
            { key: "a", header: "Audience", className: "tabular", cell: (r) => (audience.get(r.c.id) ?? 0).toLocaleString() },
            { key: "d", header: "Sent", className: "tabular", cell: (r) => (stats.find((s) => s.id === r.c.id)?.sent ?? 0).toLocaleString() },
            { key: "c", header: "Cost", className: "tabular", cell: (r) => (r.c.costCents ? formatCents(r.c.costCents) : "—") },
            { key: "w", header: "When", cell: (r) => <span className="text-xs text-muted">{r.c.sentAt ? `Sent ${formatInTz(r.c.sentAt, tz, "short")}` : r.c.scheduledAt ? `Scheduled ${formatInTz(r.c.scheduledAt, tz, "short")}` : `Created by ${r.creator ?? "—"}`}</span> },
          ]}
        />
      </Card>
    </>
  );
}
