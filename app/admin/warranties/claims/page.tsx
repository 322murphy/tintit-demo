import type { Metadata } from "next";
import { and, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { customers, warranties, warrantyClaims } from "@/lib/db/schema";
import { requireStaff } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { orgTimezone } from "@/lib/services/core";
import { DataTable, EmptyState, FilterBar, FilterSelect, PageHeader, Pagination, StatusBadge, Tabs, pageParam, strParam } from "@/components/ui/primitives";
import { formatInTz, relativeTime } from "@/lib/dates";
import { customerName, titleCase } from "@/lib/utils";

export const metadata: Metadata = { title: "Warranty claims" };
const PAGE_SIZE = 25;
const OPEN = ["submitted", "under_review", "inspection_scheduled", "awaiting_manufacturer", "approved", "replacement_scheduled"];

export default async function ClaimsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("warranties.view");
  const params = await searchParams;
  const db = await getDb();
  const page = pageParam(params.page);
  const q = strParam(params.q);
  const status = strParam(params.status);
  const scoped = await scopedLocationIds(ctx);
  const tz = await orgTimezone(db, ctx.orgId);
  const where: SQL[] = [eq(warrantyClaims.orgId, ctx.orgId)];
  if (scoped) where.push(or(inArray(warranties.locationId, scoped.length ? scoped : ["00000000-0000-0000-0000-000000000000"]), isNull(warranties.locationId))!);
  if (status === "all") {
    // no filter
  } else if (status) where.push(eq(warrantyClaims.status, status as never));
  else where.push(inArray(warrantyClaims.status, OPEN as never[]));
  if (q) {
    const like = `%${q}%`;
    where.push(or(ilike(warrantyClaims.number, like), ilike(warranties.number, like), ilike(customers.firstName, like), ilike(customers.lastName, like), sql`(${customers.firstName} || ' ' || ${customers.lastName}) ilike ${like}`, ilike(warrantyClaims.issueType, like))!);
  }
  const [[{ total }], rows, [{ warrantiesTotal }]] = await Promise.all([
    db.select({ total: sql<number>`count(*)::int` }).from(warrantyClaims).innerJoin(warranties, eq(warranties.id, warrantyClaims.warrantyId)).innerJoin(customers, eq(customers.id, warrantyClaims.customerId)).where(and(...where)),
    db
      .select({ c: warrantyClaims, w: { id: warranties.id, number: warranties.number }, cust: customers })
      .from(warrantyClaims)
      .innerJoin(warranties, eq(warranties.id, warrantyClaims.warrantyId))
      .innerJoin(customers, eq(customers.id, warrantyClaims.customerId))
      .where(and(...where))
      .orderBy(desc(warrantyClaims.updatedAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db.select({ warrantiesTotal: sql<number>`count(*)::int` }).from(warranties).where(eq(warranties.orgId, ctx.orgId)),
  ]);

  return (
    <>
      <PageHeader title="Warranty claims" description="Review, inspect, decide and schedule replacements. Customer-visible notes appear on their claim timeline." breadcrumbs={[{ label: "Warranties", href: "/admin/warranties" }, { label: "Claims" }]} />
      <Tabs
        tabs={[
          { key: "w", label: "Certificates", href: "/admin/warranties", count: warrantiesTotal },
          { key: "c", label: "Claims", href: "/admin/warranties/claims", count: total },
        ]}
        active="c"
      />
      <FilterBar path="/admin/warranties/claims" params={params} searchPlaceholder="Claim #, warranty #, customer, issue…">
        <FilterSelect name="status" label="Status" value={status} options={[{ value: "all", label: "All (incl. closed)" }, ...["submitted", "under_review", "inspection_scheduled", "awaiting_manufacturer", "approved", "replacement_scheduled", "denied", "resolved"].map((s) => ({ value: s, label: titleCase(s) }))]} />
      </FilterBar>
      <DataTable
        rows={rows}
        rowKey={(r) => r.c.id}
        rowHref={(r) => `/admin/warranties/claims/${r.c.id}`}
        empty={<EmptyState title={status || q ? "No claims match" : "No open claims"} description="Customers submit claims from their portal; they appear here for review." />}
        columns={[
          { key: "n", header: "Claim", cell: (r) => r.c.number },
          { key: "cu", header: "Customer", cell: (r) => customerName(r.cust) },
          { key: "w", header: "Warranty", cell: (r) => <span className="text-xs">{r.w.number}</span> },
          { key: "i", header: "Issue", cell: (r) => r.c.issueType },
          { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.c.status} /> },
          { key: "d", header: "Submitted", cell: (r) => <span className="text-xs text-muted">{formatInTz(r.c.createdAt, tz, "date")}</span> },
          { key: "u", header: "Updated", cell: (r) => <span className="text-xs text-muted">{relativeTime(r.c.updatedAt)}</span> },
        ]}
      />
      <Pagination path="/admin/warranties/claims" page={page} pageSize={PAGE_SIZE} total={total} params={params} />
    </>
  );
}
