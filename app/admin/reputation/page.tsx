import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { customers, feedback, jobs } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { getSettings } from "@/lib/settings";
import { Card, CardBody, CardHeader, DataTable, EmptyState, Stat, StatusBadge, FilterBar, FilterSelect, DefinitionList, strParam } from "@/components/ui/primitives";
import { formatInTz, relativeTime } from "@/lib/dates";
import { customerName, truncate } from "@/lib/utils";

export const metadata: Metadata = { title: "Reputation" };

const STATUSES = [
  { value: "new", label: "New" },
  { value: "reviewed", label: "Reviewed" },
  { value: "complaint_open", label: "Complaint open" },
  { value: "resolved", label: "Resolved" },
];

function Stars({ n }: { n: number }) {
  return (
    <span aria-label={`${n} out of 5`} className="whitespace-nowrap text-sm">
      <span className="text-brand">{"★".repeat(n)}</span>
      <span className="text-faint">{"★".repeat(Math.max(0, 5 - n))}</span>
    </span>
  );
}

export default async function ReputationInboxPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("reputation.view");
  const params = await searchParams;
  const status = strParam(params.status);
  const rating = strParam(params.rating);
  const db = await getDb();
  const s = await getSettings(db, ctx.orgId);
  const where: SQL[] = [eq(feedback.orgId, ctx.orgId)];
  if (status && STATUSES.some((x) => x.value === status)) where.push(eq(feedback.status, status as never));
  if (rating === "low") where.push(sql`${feedback.rating} <= 3`);
  if (rating === "high") where.push(sql`${feedback.rating} >= 4`);
  const q = strParam(params.q);
  if (q) where.push(sql`(${feedback.comment} ilike ${`%${q}%`} or ${customers.firstName} ilike ${`%${q}%`} or ${customers.lastName} ilike ${`%${q}%`})`);
  const rows = await db
    .select({ f: feedback, c: { id: customers.id, firstName: customers.firstName, lastName: customers.lastName, companyName: customers.companyName }, jobNumber: jobs.number })
    .from(feedback)
    .innerJoin(customers, eq(customers.id, feedback.customerId))
    .leftJoin(jobs, eq(jobs.id, feedback.jobId))
    .where(and(...where))
    .orderBy(desc(feedback.createdAt))
    .limit(200);
  const [agg] = await db
    .select({
      n: sql<number>`count(*)::int`,
      avg: sql<number>`coalesce(avg(${feedback.rating}), 0)::float`,
      open: sql<number>`count(*) filter (where ${feedback.status} = 'complaint_open')::int`,
      fresh: sql<number>`count(*) filter (where ${feedback.status} = 'new')::int`,
      permitted: sql<number>`count(*) filter (where ${feedback.canPublish})::int`,
    })
    .from(feedback)
    .where(eq(feedback.orgId, ctx.orgId));
  return (
    <>
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Feedback received" value={agg?.n ?? 0} />
        <Stat label="Average rating" value={agg?.n ? `${agg.avg.toFixed(1)} / 5` : "—"} />
        <Stat label="New" value={agg?.fresh ?? 0} href="/admin/reputation?status=new" />
        <Stat label="Open complaints" value={agg?.open ?? 0} href="/admin/reputation?status=complaint_open" />
        <Stat label="OK to publish" value={agg?.permitted ?? 0} hint="Customer permission recorded" />
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div>
          <FilterBar path="/admin/reputation" params={params} searchPlaceholder="Comment or customer…">
            <FilterSelect name="status" label="Status" value={status} options={STATUSES} />
            <FilterSelect name="rating" label="Rating" value={rating} options={[{ value: "low", label: "1–3 stars" }, { value: "high", label: "4–5 stars" }]} />
          </FilterBar>
          <DataTable
            rows={rows}
            rowKey={(r) => r.f.id}
            rowHref={(r) => `/admin/reputation/feedback/${r.f.id}`}
            empty={<EmptyState title="No feedback yet" description="Feedback arrives from post-job surveys and the customer portal." />}
            columns={[
              { key: "r", header: "Rating", cell: (r) => <Stars n={r.f.rating} /> },
              { key: "c", header: "Customer", cell: (r) => <span>{customerName(r.c)}</span> },
              { key: "m", header: "Comment", cell: (r) => <span className="text-sm text-muted">{truncate(r.f.comment, 90) || "—"}</span> },
              { key: "j", header: "Job", cell: (r) => <span className="text-xs">{r.jobNumber ?? "—"}</span> },
              { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.f.status === "new" ? "pending" : r.f.status === "complaint_open" ? "overdue" : r.f.status === "reviewed" ? "viewed" : "resolved"} label={STATUSES.find((x) => x.value === r.f.status)?.label} /> },
              { key: "w", header: "Received", cell: (r) => <span className="text-xs text-muted" title={formatInTz(r.f.createdAt, s.regional.timezone)}>{relativeTime(r.f.createdAt)}</span> },
            ]}
          />
        </div>
        <Card className="self-start">
          <CardHeader title="Review settings" />
          <CardBody className="space-y-3 text-sm">
            <DefinitionList
              className="sm:grid-cols-1"
              items={[
                { label: "Google review link", value: s.company.googleReviewUrl ? <a href={s.company.googleReviewUrl} className="break-all underline" target="_blank" rel="noopener noreferrer">{s.company.googleReviewUrl}</a> : <span className="text-warning">Not set — invitations will have no link</span> },
                { label: "Invitation delay", value: `${s.reviews.inviteDelayHours} hours after delivery` },
                { label: "Channel", value: s.reviews.inviteChannel === "sms" ? "Text message" : "Email" },
              ]}
            />
            {can(ctx, "settings.view") ? (
              <p className="flex flex-col gap-1 text-xs">
                <Link href="/admin/settings/company" className="underline">
                  Edit review link
                </Link>
                <Link href="/admin/settings/notifications" className="underline">
                  Edit delay & channel
                </Link>
              </p>
            ) : (
              <p className="text-xs text-muted">An owner or admin can change these in Settings.</p>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}
