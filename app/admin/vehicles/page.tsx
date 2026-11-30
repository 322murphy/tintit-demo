import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { Car } from "lucide-react";
import { getDb } from "@/lib/db";
import { customers, fleetAccounts, jobs, vehicleClasses, vehicles } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { DataTable, EmptyState, FilterBar, FilterSelect, PageHeader, Pagination, Badge, pageParam, strParam } from "@/components/ui/primitives";
import { customerName, vehicleLabel } from "@/lib/utils";
import { relativeTime } from "@/lib/dates";
import { NewVehicleDialog } from "./vehicle-forms";

export const metadata: Metadata = { title: "Vehicles" };
const PAGE_SIZE = 25;

export default async function VehiclesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("customers.view");
  const params = await searchParams;
  const db = await getDb();
  const page = pageParam(params.page);
  const q = strParam(params.q);
  const cls = strParam(params.class);
  const fleet = strParam(params.fleet);
  const locs = await scopedLocationIds(ctx);

  const where: SQL[] = [eq(vehicles.orgId, ctx.orgId)];
  if (locs) where.push(or(isNull(vehicles.customerId), isNull(customers.locationId), inArray(customers.locationId, locs))!);
  const isUuid = (s?: string) => Boolean(s && /^[0-9a-f-]{36}$/i.test(s));
  if (cls === "none") where.push(isNull(vehicles.vehicleClassId));
  else if (isUuid(cls)) where.push(eq(vehicles.vehicleClassId, cls!));
  if (fleet === "retail") where.push(isNull(vehicles.fleetAccountId));
  else if (fleet === "any") where.push(sql`${vehicles.fleetAccountId} is not null`);
  else if (isUuid(fleet)) where.push(eq(vehicles.fleetAccountId, fleet!));
  if (q) {
    const like = `%${q}%`;
    where.push(
      or(
        ilike(vehicles.make, like),
        ilike(vehicles.model, like),
        ilike(vehicles.trim, like),
        ilike(vehicles.vin, like),
        ilike(vehicles.plate, like),
        ilike(vehicles.unitNumber, like),
        ilike(vehicles.color, like),
        sql`(coalesce(${vehicles.year}::text, '') || ' ' || ${vehicles.make} || ' ' || ${vehicles.model}) ilike ${like}`,
        ilike(customers.firstName, like),
        ilike(customers.lastName, like),
        ilike(customers.companyName, like),
        sql`(coalesce(${customers.firstName}, '') || ' ' || coalesce(${customers.lastName}, '')) ilike ${like}`,
        ilike(fleetAccounts.name, like),
        ilike(vehicleClasses.name, like),
      )!,
    );
  }
  const cond = and(...where);
  const from = () =>
    db
      .select({
        v: vehicles,
        c: customers,
        fleetName: fleetAccounts.name,
        className: vehicleClasses.name,
        jobCount: sql<number>`(select count(*)::int from ${jobs} where ${jobs.vehicleId} = ${vehicles.id})`,
      })
      .from(vehicles)
      .leftJoin(customers, eq(customers.id, vehicles.customerId))
      .leftJoin(fleetAccounts, eq(fleetAccounts.id, vehicles.fleetAccountId))
      .leftJoin(vehicleClasses, eq(vehicleClasses.id, vehicles.vehicleClassId));

  const [[{ total }], rows, classes, accounts] = await Promise.all([
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(vehicles)
      .leftJoin(customers, eq(customers.id, vehicles.customerId))
      .leftJoin(fleetAccounts, eq(fleetAccounts.id, vehicles.fleetAccountId))
      .leftJoin(vehicleClasses, eq(vehicleClasses.id, vehicles.vehicleClassId))
      .where(cond),
    from()
      .where(cond)
      .orderBy(desc(vehicles.createdAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db.select().from(vehicleClasses).where(eq(vehicleClasses.orgId, ctx.orgId)).orderBy(asc(vehicleClasses.position)),
    db.select({ id: fleetAccounts.id, name: fleetAccounts.name }).from(fleetAccounts).where(eq(fleetAccounts.orgId, ctx.orgId)).orderBy(asc(fleetAccounts.name)),
  ]);

  return (
    <>
      <PageHeader
        title="Vehicles"
        description="Every vehicle on file — retail customers, dealership stock and fleet units — with its full service history."
        actions={can(ctx, "customers.update") ? <NewVehicleDialog classes={classes.map((c) => ({ id: c.id, name: c.name }))} /> : null}
      />
      <FilterBar path="/admin/vehicles" params={params} searchPlaceholder="Year, make, model, VIN, plate, owner…">
        <FilterSelect name="class" label="Class" value={cls} options={[...classes.map((c) => ({ value: c.id, label: c.name })), { value: "none", label: "Unclassified" }]} />
        <FilterSelect name="fleet" label="Account" value={fleet} options={[{ value: "retail", label: "Retail only" }, { value: "any", label: "Any fleet / dealer" }, ...accounts.map((a) => ({ value: a.id, label: a.name }))]} />
      </FilterBar>
      <DataTable
        rows={rows}
        rowKey={(r) => r.v.id}
        rowHref={(r) => `/admin/vehicles/${r.v.id}`}
        empty={<EmptyState icon={Car} title={q || cls || fleet ? "No vehicles match these filters" : "No vehicles yet"} description="Vehicles are added from quotes, bookings and customer profiles." />}
        columns={[
          {
            key: "v",
            header: "Vehicle",
            cell: (r) => (
              <span>
                {vehicleLabel(r.v)}
                {r.v.color ? <span className="block text-xs font-normal text-muted">{r.v.color}</span> : null}
              </span>
            ),
          },
          { key: "class", header: "Class", cell: (r) => (r.className ? <Badge>{r.className}</Badge> : <span className="text-xs text-faint">Unclassified</span>) },
          { key: "vin", header: "VIN / plate", cell: (r) => <span className="font-mono text-xs">{[r.v.vin, r.v.plate].filter(Boolean).join(" · ") || "—"}</span> },
          { key: "unit", header: "Unit #", cell: (r) => <span className="text-xs">{r.v.unitNumber ?? "—"}</span> },
          {
            key: "owner",
            header: "Owner",
            cell: (r) =>
              r.c ? (
                <Link href={`/admin/customers/${r.c.id}`} className="text-sm hover:underline">
                  {customerName(r.c)}
                </Link>
              ) : (
                <span className="text-faint">—</span>
              ),
          },
          {
            key: "fleet",
            header: "Account",
            cell: (r) =>
              r.fleetName && r.v.fleetAccountId ? (
                <Link href={`/admin/fleet/${r.v.fleetAccountId}`} className="text-xs hover:underline">
                  {r.fleetName}
                </Link>
              ) : (
                <span className="text-xs text-faint">Retail</span>
              ),
          },
          { key: "jobs", header: "Jobs", className: "tabular text-right", headerClassName: "text-right", cell: (r) => r.jobCount },
          { key: "added", header: "Added", cell: (r) => <span className="text-xs text-muted">{relativeTime(r.v.createdAt)}</span> },
        ]}
      />
      <Pagination path="/admin/vehicles" page={page} pageSize={PAGE_SIZE} total={total} params={params} />
    </>
  );
}
