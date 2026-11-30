import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, ilike, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { FileText, Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { customers, estimates, users } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { orgTimezone } from "@/lib/services/core";
import { estimateIsExpired } from "@/lib/services/estimates";
import { Badge, DataTable, EmptyState, FilterBar, FilterSelect, PageHeader, Pagination, StatusBadge, Stat, Tabs, pageParam, strParam, withParams } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { customerName, titleCase } from "@/lib/utils";
import { formatCents } from "@/lib/money";
import { formatInTz, relativeTime } from "@/lib/dates";

export const metadata: Metadata = { title: "Estimates" };
const PAGE_SIZE = 25;
const STATUSES = ["draft", "sent", "viewed", "accepted", "declined", "expired", "converted"] as const;

export default async function EstimatesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("estimates.view");
  const params = await searchParams;
  const db = await getDb();
  const page = pageParam(params.page);
  const q = strParam(params.q);
  const status = strParam(params.status);
  const kind = strParam(params.kind);
  const review = strParam(params.review);
  const locs = await scopedLocationIds(ctx);
  const now = new Date();

  const base: SQL[] = [eq(estimates.orgId, ctx.orgId)];
  if (locs) base.push(or(isNull(estimates.locationId), inArray(estimates.locationId, locs))!);
  if (kind === "automotive" || kind === "architectural" || kind === "manual") base.push(eq(estimates.kind, kind));
  if (review === "1") base.push(eq(estimates.requiresReview, true));
  if (q) {
    const like = `%${q}%`;
    base.push(
      or(
        ilike(estimates.number, like),
        ilike(estimates.title, like),
        ilike(customers.companyName, like),
        ilike(customers.email, like),
        sql`(coalesce(${customers.firstName}, '') || ' ' || coalesce(${customers.lastName}, '')) ilike ${like}`,
      )!,
    );
  }
  const expiredCond = or(eq(estimates.status, "expired"), and(inArray(estimates.status, ["draft", "sent", "viewed"]), lt(estimates.validUntil, now)))!;
  const where = [...base];
  if (status === "expired") where.push(expiredCond);
  else if (status && (STATUSES as readonly string[]).includes(status)) where.push(eq(estimates.status, status as never));
  else where.push(sql`${estimates.status} <> 'superseded'`);

  const cond = and(...where);
  const [[{ total }], rows, counts, [{ expired }], [pipeline], TZ] = await Promise.all([
    db.select({ total: sql<number>`count(*)::int` }).from(estimates).innerJoin(customers, eq(customers.id, estimates.customerId)).where(cond),
    db
      .select({ e: estimates, c: customers, rep: users.name })
      .from(estimates)
      .innerJoin(customers, eq(customers.id, estimates.customerId))
      .leftJoin(users, eq(users.id, estimates.createdBy))
      .where(cond)
      .orderBy(desc(estimates.createdAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db.select({ status: estimates.status, n: sql<number>`count(*)::int` }).from(estimates).innerJoin(customers, eq(customers.id, estimates.customerId)).where(and(...base)).groupBy(estimates.status),
    db.select({ expired: sql<number>`count(*)::int` }).from(estimates).innerJoin(customers, eq(customers.id, estimates.customerId)).where(and(...base, expiredCond)),
    db
      .select({
        openValue: sql<number>`coalesce(sum(case when ${estimates.status} in ('sent','viewed') and (${estimates.validUntil} is null or ${estimates.validUntil} >= now()) then ${estimates.totalCents} else 0 end), 0)::int`,
        wonValue: sql<number>`coalesce(sum(case when ${estimates.status} in ('accepted','converted') and ${estimates.acceptedAt} >= now() - interval '30 days' then ${estimates.totalCents} else 0 end), 0)::int`,
        decided: sql<number>`count(*) filter (where ${estimates.status} in ('accepted','converted','declined'))::int`,
        won: sql<number>`count(*) filter (where ${estimates.status} in ('accepted','converted'))::int`,
        review: sql<number>`count(*) filter (where ${estimates.requiresReview} and ${estimates.status} not in ('accepted','converted','declined'))::int`,
      })
      .from(estimates)
      .where(and(eq(estimates.orgId, ctx.orgId), locs ? or(isNull(estimates.locationId), inArray(estimates.locationId, locs)) : undefined)),
    orgTimezone(db, ctx.orgId),
  ]);
  const countOf = (s: string) => counts.find((c) => c.status === s)?.n ?? 0;
  const all = counts.filter((c) => c.status !== "superseded").reduce((s, c) => s + c.n, 0);
  const tabs = [
    { key: "all", label: "All", count: all, href: withParams("/admin/estimates", { status: null, page: null }, params) },
    ...STATUSES.map((s) => ({ key: s, label: titleCase(s), count: s === "expired" ? expired : countOf(s), href: withParams("/admin/estimates", { status: s, page: null }, params) })),
  ];

  return (
    <>
      <PageHeader
        title="Estimates"
        description="Automotive quotes, architectural proposals and custom estimates — versioned, sendable and signable online."
        actions={
          can(ctx, "estimates.create") ? (
            <LinkButton href="/admin/estimates/new" size="sm">
              <Plus className="size-4" aria-hidden /> New estimate
            </LinkButton>
          ) : null
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Open pipeline" value={formatCents(pipeline?.openValue ?? 0)} hint="Sent or viewed, still valid" href="/admin/estimates?status=sent" />
        <Stat label="Accepted (30 days)" value={formatCents(pipeline?.wonValue ?? 0)} />
        <Stat label="Close rate" value={pipeline?.decided ? `${Math.round((pipeline.won / pipeline.decided) * 100)}%` : "—"} hint={`${pipeline?.won ?? 0} of ${pipeline?.decided ?? 0} decided`} />
        <Stat label="Needs review" value={pipeline?.review ?? 0} hint="Must be repriced before sending" href="/admin/estimates?review=1" />
      </div>
      <Tabs tabs={tabs} active={status && (STATUSES as readonly string[]).includes(status) ? status : "all"} />
      <FilterBar path="/admin/estimates" params={params} searchPlaceholder="Number, title or customer…">
        {status ? <input type="hidden" name="status" value={status} /> : null}
        <FilterSelect
          name="kind"
          label="Kind"
          value={kind}
          options={[
            { value: "automotive", label: "Automotive" },
            { value: "architectural", label: "Architectural" },
            { value: "manual", label: "Custom / manual" },
          ]}
        />
        <FilterSelect name="review" label="Review" value={review} options={[{ value: "1", label: "Needs review" }]} />
      </FilterBar>
      <DataTable
        rows={rows}
        rowKey={(r) => r.e.id}
        rowHref={(r) => `/admin/estimates/${r.e.id}`}
        empty={<EmptyState icon={FileText} title={q || status || kind || review ? "No estimates match" : "No estimates yet"} description="Estimates come from the instant quote, from leads, or are built here by staff." action={can(ctx, "estimates.create") ? <LinkButton href="/admin/estimates/new" size="sm">New estimate</LinkButton> : null} />}
        columns={[
          { key: "n", header: "Number", cell: (r) => <span className="font-mono text-xs">{r.e.number}</span> },
          {
            key: "c",
            header: "Customer",
            cell: (r) => (
              <Link href={`/admin/customers/${r.c.id}`} className="text-sm hover:underline">
                {customerName(r.c)}
              </Link>
            ),
          },
          {
            key: "t",
            header: "Title",
            cell: (r) => (
              <span className="block max-w-[280px] truncate text-sm" title={r.e.title}>
                {r.e.title}
                <span className="block text-xs text-muted">
                  {titleCase(r.e.kind)} · v{r.e.currentVersion} · {titleCase(r.e.source)}
                </span>
              </span>
            ),
          },
          {
            key: "s",
            header: "Status",
            cell: (r) => (
              <span className="flex flex-wrap gap-1">
                <StatusBadge status={r.e.status} />
                {estimateIsExpired(r.e) && r.e.status !== "expired" ? <Badge>Expired</Badge> : null}
                {r.e.requiresReview && !["accepted", "converted", "declined"].includes(r.e.status) ? <Badge tone="warning">Review</Badge> : null}
              </span>
            ),
          },
          { key: "tot", header: "Total", className: "tabular text-right", headerClassName: "text-right", cell: (r) => formatCents(r.e.totalCents) },
          { key: "v", header: "Valid until", cell: (r) => <span className="text-xs text-muted">{r.e.validUntil ? formatInTz(r.e.validUntil, TZ, "date") : "—"}</span> },
          { key: "d", header: "Created", cell: (r) => <span className="text-xs text-muted">{relativeTime(r.e.createdAt)}<span className="block text-faint">{r.rep ?? "Online"}</span></span> },
        ]}
      />
      <Pagination path="/admin/estimates" page={page} pageSize={PAGE_SIZE} total={total} params={params} />
    </>
  );
}
