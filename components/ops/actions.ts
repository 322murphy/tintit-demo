"use server";

import { and, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { customers, jobs, properties, vehicles } from "@/lib/db/schema";
import { can, staffAction } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { customerName, vehicleLabel } from "@/lib/utils";

export type CustomerOption = { id: string; label: string; detail: string };

/** Typeahead for staff screens that need to pick a customer. */
export async function searchCustomersAction(q: string): Promise<CustomerOption[]> {
  const ctx = await staffAction();
  if (!can(ctx, "customers.view") && !can(ctx, "calendar.create") && !can(ctx, "warranties.view")) return [];
  const term = q.trim().slice(0, 80);
  if (term.length < 2) return [];
  const db = await getDb();
  const locs = await scopedLocationIds(ctx);
  const like = `%${term}%`;
  const rows = await db
    .select()
    .from(customers)
    .where(
      and(
        eq(customers.orgId, ctx.orgId),
        isNull(customers.deletedAt),
        isNull(customers.mergedIntoId),
        locs ? or(inArray(customers.locationId, locs), isNull(customers.locationId)) : undefined,
        or(ilike(customers.firstName, like), ilike(customers.lastName, like), ilike(customers.companyName, like), ilike(customers.email, like), ilike(customers.phone, like), sql`(${customers.firstName} || ' ' || ${customers.lastName}) ilike ${like}`),
      ),
    )
    .orderBy(desc(customers.createdAt))
    .limit(10);
  return rows.map((c) => ({ id: c.id, label: customerName(c), detail: [c.phone, c.email].filter(Boolean).join(" · ") }));
}

export type CustomerAssets = {
  vehicles: { id: string; label: string }[];
  properties: { id: string; label: string }[];
  openJobs: { id: string; label: string; vehicleId: string | null; propertyId: string | null; locationId: string; durationMin: number }[];
};

/** Vehicles, properties and schedulable jobs for a customer (appointment form). */
export async function customerAssetsAction(customerId: string): Promise<CustomerAssets> {
  const ctx = await staffAction();
  if (!can(ctx, "customers.view") && !can(ctx, "calendar.create")) return { vehicles: [], properties: [], openJobs: [] };
  const db = await getDb();
  const [c] = await db.select({ id: customers.id }).from(customers).where(and(eq(customers.id, customerId), eq(customers.orgId, ctx.orgId))).limit(1);
  if (!c) return { vehicles: [], properties: [], openJobs: [] };
  const [vs, ps, js] = await Promise.all([
    db.select().from(vehicles).where(eq(vehicles.customerId, c.id)).orderBy(desc(vehicles.createdAt)),
    db.select().from(properties).where(eq(properties.customerId, c.id)),
    db
      .select()
      .from(jobs)
      .where(and(eq(jobs.customerId, c.id), eq(jobs.orgId, ctx.orgId), inArray(jobs.status, ["pending", "awaiting_deposit", "scheduled"])))
      .orderBy(desc(jobs.createdAt)),
  ]);
  return {
    vehicles: vs.map((v) => ({ id: v.id, label: [vehicleLabel(v), v.color, v.plate].filter(Boolean).join(" · ") })),
    properties: ps.map((p) => ({ id: p.id, label: [p.name, p.addressLine1, p.city].filter(Boolean).join(" · ") })),
    openJobs: js.map((j) => ({ id: j.id, label: `${j.number} — ${j.title}`, vehicleId: j.vehicleId, propertyId: j.propertyId, locationId: j.locationId, durationMin: Math.max(60, j.estimatedLaborMin || 120) })),
  };
}
