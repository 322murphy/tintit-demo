import type { Metadata } from "next";
import { and, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { customers, properties, vehicles, warranties, warrantyClaims } from "@/lib/db/schema";
import { requireStaff } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { Badge, DataTable, EmptyState, FilterBar, FilterSelect, PageHeader, Pagination, StatusBadge, Tabs, pageParam, strParam } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { customerName, titleCase, vehicleLabel } from "@/lib/utils";

export const metadata: Metadata = { title: "Warranties" };
const PAGE_SIZE = 25;

export default async function WarrantiesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("warranties.view");
  const params = await searchParams;
  const db = await getDb();
  const page = pageParam(params.page);
  const q = strParam(params.q);
  const status = strParam(params.status);
  const reg = strParam(params.reg);
  const scoped = await scopedLocationIds(ctx);
  const where: SQL[] = [eq(warranties.orgId, ctx.orgId)];
  if (scoped) where.push(or(inArray(warranties.locationId, scoped.length ? scoped : ["00000000-0000-0000-0000-000000000000"]), isNull(warranties.locationId))!);
  if (status) where.push(eq(warranties.status, status as never));
  if (reg) where.push(eq(warranties.manufacturerRegistrationStatus, reg as never));
  if (q) {
    const like = `%${q}%`;
    where.push(or(ilike(warranties.number, like), ilike(customers.firstName, like), ilike(customers.lastName, like), ilike(customers.companyName, like), sql`(${customers.firstName} || ' ' || ${customers.lastName}) ilike ${like}`, ilike(vehicles.vin, like), ilike(vehicles.plate, like), ilike(warranties.lotNumber, like))!);
  }
  const [[{ total }], rows, [{ openClaims }]] = await Promise.all([
    db.select({ total: sql<number>`count(*)::int` }).from(warranties).innerJoin(customers, eq(customers.id, warranties.customerId)).leftJoin(vehicles, eq(vehicles.id, warranties.vehicleId)).where(and(...where)),
    db
      .select({ w: warranties, c: customers, v: vehicles, p: properties.name, claims: sql<number>`(select count(*) from ${warrantyClaims} where ${warrantyClaims.warrantyId} = ${warranties.id})::int` })
      .from(warranties)
      .innerJoin(customers, eq(customers.id, warranties.customerId))
      .leftJoin(vehicles, eq(vehicles.id, warranties.vehicleId))
      .leftJoin(properties, eq(properties.id, warranties.propertyId))
      .where(and(...where))
      .orderBy(desc(warranties.installedOn), desc(warranties.createdAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db.select({ openClaims: sql<number>`count(*)::int` }).from(warrantyClaims).where(and(eq(warrantyClaims.orgId, ctx.orgId), inArray(warrantyClaims.status, ["submitted", "under_review", "inspection_scheduled", "awaiting_manufacturer", "approved", "replacement_scheduled"]))),
  ]);

  return (
    <>
      <PageHeader
        title="Warranties"
        description="Certificates issued automatically when jobs complete. Manufacturer registration is recorded by staff — it is never claimed automatically."
        actions={
          <LinkButton href="/admin/warranties/claims" size="sm" variant="outline">
            Claims {openClaims ? <Badge tone="warning">{openClaims} open</Badge> : null}
          </LinkButton>
        }
      />
      <Tabs
        tabs={[
          { key: "w", label: "Certificates", href: "/admin/warranties", count: total },
          { key: "c", label: "Claims", href: "/admin/warranties/claims", count: openClaims },
        ]}
        active="w"
      />
      <FilterBar path="/admin/warranties" params={params} searchPlaceholder="Number, customer, VIN, plate, lot…">
        <FilterSelect name="status" label="Status" value={status} options={[{ value: "active", label: "Active" }, { value: "void", label: "Void" }, { value: "expired", label: "Expired" }]} />
        <FilterSelect name="reg" label="Registration" value={reg} options={[{ value: "not_registered", label: "Not registered" }, { value: "manual_pending", label: "Pending (manual)" }, { value: "registered", label: "Registered" }]} />
      </FilterBar>
      <DataTable
        rows={rows}
        rowKey={(r) => r.w.id}
        rowHref={(r) => `/admin/warranties/${r.w.id}`}
        empty={<EmptyState title={q || status || reg ? "No warranties match" : "No warranties yet"} description="A warranty is issued when a job passes QC and is marked complete." />}
        columns={[
          { key: "n", header: "Warranty", cell: (r) => r.w.number },
          { key: "c", header: "Customer", cell: (r) => customerName(r.c) },
          { key: "v", header: "Vehicle / property", cell: (r) => <span className="text-sm">{r.v ? `${vehicleLabel(r.v)}${r.v.vin ? ` · ${r.v.vin.slice(-6)}` : ""}` : (r.p ?? "—")}</span> },
          { key: "f", header: "Film", cell: (r) => <span className="text-sm">{[r.w.productSeries, r.w.vlt ? `${r.w.vlt}%` : null].filter(Boolean).join(" · ") || "—"}</span> },
          { key: "i", header: "Installed", cell: (r) => <span className="text-xs">{r.w.installedOn}</span> },
          { key: "e", header: "Expires", cell: (r) => <span className="text-xs">{r.w.expiresOn ?? "Per terms"}</span> },
          { key: "reg", header: "Registration", cell: (r) => <Badge tone={r.w.manufacturerRegistrationStatus === "registered" ? "success" : r.w.manufacturerRegistrationStatus === "manual_pending" ? "warning" : "neutral"}>{titleCase(r.w.manufacturerRegistrationStatus)}</Badge> },
          { key: "cl", header: "Claims", className: "tabular", cell: (r) => (r.claims ? <Badge tone="info">{r.claims}</Badge> : <span className="text-faint">—</span>) },
          { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.w.status} /> },
        ]}
      />
      <Pagination path="/admin/warranties" page={page} pageSize={PAGE_SIZE} total={total} params={params} />
    </>
  );
}
