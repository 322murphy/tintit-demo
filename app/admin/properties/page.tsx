import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { Building2, Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { customers, estimates, properties, propertyWindows } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { Badge, DataTable, EmptyState, FilterBar, FilterSelect, PageHeader, Pagination, pageParam, strParam } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { customerName, titleCase } from "@/lib/utils";
import { relativeTime } from "@/lib/dates";

export const metadata: Metadata = { title: "Properties" };
const PAGE_SIZE = 25;

export default async function PropertiesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("customers.view");
  const params = await searchParams;
  const db = await getDb();
  const page = pageParam(params.page);
  const q = strParam(params.q);
  const kind = strParam(params.kind);
  const locs = await scopedLocationIds(ctx);

  const where: SQL[] = [eq(properties.orgId, ctx.orgId)];
  if (locs) where.push(or(isNull(customers.locationId), inArray(customers.locationId, locs))!);
  if (kind === "residential" || kind === "commercial") where.push(eq(properties.kind, kind));
  if (q) {
    const like = `%${q}%`;
    where.push(
      or(
        ilike(properties.name, like),
        ilike(properties.addressLine1, like),
        ilike(properties.city, like),
        ilike(properties.postalCode, like),
        ilike(customers.companyName, like),
        sql`(coalesce(${customers.firstName}, '') || ' ' || coalesce(${customers.lastName}, '')) ilike ${like}`,
      )!,
    );
  }
  const cond = and(...where);
  const [[{ total }], rows] = await Promise.all([
    db.select({ total: sql<number>`count(*)::int` }).from(properties).innerJoin(customers, eq(customers.id, properties.customerId)).where(cond),
    db
      .select({
        p: properties,
        c: customers,
        windows: sql<number>`(select coalesce(sum(${propertyWindows.quantity}), 0)::int from ${propertyWindows} where ${propertyWindows.propertyId} = ${properties.id})`,
        sqft: sql<number>`(select coalesce(sum(${propertyWindows.widthIn} * ${propertyWindows.heightIn} / 144.0 * ${propertyWindows.quantity}), 0)::float from ${propertyWindows} where ${propertyWindows.propertyId} = ${properties.id})`,
        proposals: sql<number>`(select count(*)::int from ${estimates} where ${estimates.propertyId} = ${properties.id})`,
      })
      .from(properties)
      .innerJoin(customers, eq(customers.id, properties.customerId))
      .where(cond)
      .orderBy(desc(properties.createdAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
  ]);

  return (
    <>
      <PageHeader
        title="Properties"
        description="Homes and commercial sites with recorded window measurements for architectural film proposals."
        actions={
          can(ctx, "customers.update") ? (
            <LinkButton href="/admin/properties/new" size="sm">
              <Plus className="size-4" aria-hidden /> New property
            </LinkButton>
          ) : null
        }
      />
      <FilterBar path="/admin/properties" params={params} searchPlaceholder="Property, address, customer…">
        <FilterSelect
          name="kind"
          label="Type"
          value={kind}
          options={[
            { value: "residential", label: "Residential" },
            { value: "commercial", label: "Commercial" },
          ]}
        />
      </FilterBar>
      <DataTable
        rows={rows}
        rowKey={(r) => r.p.id}
        rowHref={(r) => `/admin/properties/${r.p.id}`}
        empty={<EmptyState icon={Building2} title={q || kind ? "No properties match" : "No properties yet"} description="Add a property from a residential or commercial customer to record window measurements." />}
        columns={[
          { key: "n", header: "Property", cell: (r) => r.p.name },
          { key: "k", header: "Type", cell: (r) => <Badge tone={r.p.kind === "commercial" ? "info" : "neutral"}>{titleCase(r.p.kind)}</Badge> },
          {
            key: "c",
            header: "Customer",
            cell: (r) => (
              <Link href={`/admin/customers/${r.c.id}`} className="text-sm hover:underline">
                {customerName(r.c)}
              </Link>
            ),
          },
          { key: "a", header: "Address", cell: (r) => <span className="text-xs text-muted">{[r.p.addressLine1, r.p.city, r.p.state].filter(Boolean).join(", ") || "—"}</span> },
          { key: "w", header: "Windows", className: "tabular text-right", headerClassName: "text-right", cell: (r) => (r.windows ? r.windows : <span className="text-xs text-warning">Not measured</span>) },
          { key: "s", header: "Sq ft", className: "tabular text-right", headerClassName: "text-right", cell: (r) => (r.sqft ? r.sqft.toFixed(1) : "—") },
          { key: "e", header: "Proposals", className: "tabular text-right", headerClassName: "text-right", cell: (r) => r.proposals },
          { key: "d", header: "Added", cell: (r) => <span className="text-xs text-muted">{relativeTime(r.p.createdAt)}</span> },
        ]}
      />
      <Pagination path="/admin/properties" page={page} pageSize={PAGE_SIZE} total={total} params={params} />
    </>
  );
}
