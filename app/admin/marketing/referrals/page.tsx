import type { Metadata } from "next";
import Link from "next/link";
import { alias } from "drizzle-orm/pg-core";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { customers, leads, referrals } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { Card, CardHeader, DataTable, EmptyState, Stat, StatusBadge } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { ActionButton } from "@/components/settings/action-button";
import { referralSummary } from "@/lib/services/marketing";
import { formatCents } from "@/lib/money";
import { relativeTime } from "@/lib/dates";
import { customerName } from "@/lib/utils";
import { RecordReferralForm, RewardForm } from "../panels";
import { updateReferralAction } from "../actions";

export const metadata: Metadata = { title: "Referrals" };

export default async function MarketingReferralsPage() {
  const ctx = await requireStaff("marketing.view");
  const db = await getDb();
  const referred = alias(customers, "referred");
  const rows = await db
    .select({ r: referrals, referrer: { id: customers.id, firstName: customers.firstName, lastName: customers.lastName, companyName: customers.companyName }, referred: { id: referred.id, firstName: referred.firstName, lastName: referred.lastName, companyName: referred.companyName }, lead: { id: leads.id, title: leads.title } })
    .from(referrals)
    .innerJoin(customers, eq(customers.id, referrals.referrerCustomerId))
    .leftJoin(referred, eq(referred.id, referrals.referredCustomerId))
    .leftJoin(leads, eq(leads.id, referrals.referredLeadId))
    .where(eq(referrals.orgId, ctx.orgId))
    .orderBy(desc(referrals.createdAt));
  const sum = await referralSummary(db, ctx.orgId);
  const canEdit = can(ctx, "marketing.update");
  const custs = can(ctx, "marketing.create")
    ? (await db.select({ id: customers.id, firstName: customers.firstName, lastName: customers.lastName, companyName: customers.companyName }).from(customers).where(and(eq(customers.orgId, ctx.orgId), isNull(customers.deletedAt))).orderBy(asc(customers.lastName)).limit(500)).map((c) => ({ id: c.id, name: customerName(c) }))
    : [];
  const top = new Map<string, { name: string; n: number }>();
  for (const r of rows) {
    const k = r.referrer.id;
    top.set(k, { name: customerName(r.referrer), n: (top.get(k)?.n ?? 0) + 1 });
  }
  const leaders = Array.from(top.values()).sort((a, b) => b.n - a.n).slice(0, 5);
  return (
    <>
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Referrals" value={sum.total} />
        <Stat label="Pending" value={sum.pending} />
        <Stat label="Converted" value={sum.converted} hint={`${Math.round(sum.conversionRate * 100)}% conversion`} />
        <Stat label="Rewarded" value={sum.rewarded} />
        <Stat label="Rewards paid" value={formatCents(sum.rewardsCents)} />
      </div>
      {leaders.length ? <p className="mb-4 text-xs text-muted">Top referrers: {leaders.map((l) => `${l.name} (${l.n})`).join(" · ")}</p> : null}
      <Card>
        <CardHeader
          title="Referrals"
          description="Every customer has a referral code. Record referrals here or they are created when a new customer uses a code."
          actions={
            can(ctx, "marketing.create") ? (
              <Dialog trigger={<><Plus className="size-4" aria-hidden /> Record referral</>} title="Record a referral" triggerVariant="primary">
                <RecordReferralForm customers={custs} />
              </Dialog>
            ) : null
          }
        />
        <DataTable
          className="rounded-none border-0"
          rows={rows}
          rowKey={(r) => r.r.id}
          empty={<EmptyState title="No referrals yet" description="Referral programs work best with a clear, honest reward. Record the first one when a customer sends a friend." />}
          columns={[
            { key: "f", header: "Referred by", cell: (r) => <Link href={`/admin/customers/${r.referrer.id}`} className="hover:underline">{customerName(r.referrer)}</Link> },
            { key: "t", header: "New customer / lead", cell: (r) => (r.referred?.id ? <Link href={`/admin/customers/${r.referred.id}`} className="hover:underline">{customerName(r.referred)}</Link> : r.lead?.id ? <Link href={`/admin/leads/${r.lead.id}`} className="hover:underline">{r.lead.title}</Link> : <span className="text-muted">Not yet</span>) },
            { key: "c", header: "Code", cell: (r) => <span className="font-mono text-xs">{r.r.code}</span> },
            { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.r.status === "converted" ? "won" : r.r.status === "rewarded" ? "paid" : "pending"} label={r.r.status[0].toUpperCase() + r.r.status.slice(1)} /> },
            { key: "w", header: "Reward", className: "tabular", cell: (r) => (r.r.rewardCents ? formatCents(r.r.rewardCents) : "—") },
            { key: "d", header: "Created", cell: (r) => <span className="text-xs text-muted">{relativeTime(r.r.createdAt)}</span> },
            {
              key: "a",
              header: "",
              className: "text-right",
              cell: (r) =>
                canEdit ? (
                  <span className="flex flex-wrap items-end justify-end gap-2">
                    {r.r.status === "pending" ? (
                      <ActionButton action={updateReferralAction} fields={{ id: r.r.id, status: "converted" }} variant="outline">
                        Mark converted
                      </ActionButton>
                    ) : null}
                    {r.r.status === "converted" ? (
                      <Dialog trigger="Reward…" title="Record the reward" triggerSize="xs">
                        <RewardForm id={r.r.id} />
                      </Dialog>
                    ) : null}
                  </span>
                ) : null,
            },
          ]}
        />
      </Card>
    </>
  );
}
