"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { customers, vehicleClasses, vehicles } from "@/lib/db/schema";
import { staffAction, canAccessLocation, type Ctx } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { audit, logActivity } from "@/lib/services/core";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { customerName, vehicleLabel } from "@/lib/utils";
import type { DbOrTx } from "@/lib/db";

async function loadVehicle(db: DbOrTx, ctx: Ctx, id: string) {
  const [row] = await db.select({ v: vehicles, ownerLocation: customers.locationId }).from(vehicles).leftJoin(customers, eq(customers.id, vehicles.customerId)).where(and(eq(vehicles.id, id), eq(vehicles.orgId, ctx.orgId))).limit(1);
  if (!row) throw notFound("Vehicle");
  if (!canAccessLocation(ctx, row.ownerLocation)) throw forbidden();
  return row.v;
}

const editSchema = z.object({
  id: zf.uuid(),
  year: zf.optInt(),
  make: zf.req("Make", 60),
  model: zf.req("Model", 60),
  trim: zf.optStr(60),
  bodyStyle: zf.optStr(40),
  vehicleClassId: zf.optUuid(),
  doors: zf.optInt(),
  color: zf.optStr(40),
  vin: zf.optStr(17),
  plate: zf.optStr(12),
  unitNumber: zf.optStr(30),
  existingTint: zf.optStr(200),
  notes: zf.optStr(2000),
});

export async function updateVehicle(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(editSchema, form, async (input) => {
    const ctx = await staffAction("customers.update");
    const db = await getDb();
    const before = await loadVehicle(db, ctx, input.id);
    if (input.vin && !/^[A-HJ-NPR-Z0-9]{17}$/i.test(input.vin)) throw badRequest("VIN must be 17 characters (no I, O or Q).", { vin: "Invalid VIN" });
    if (input.year !== null && (input.year < 1950 || input.year > new Date().getFullYear() + 2)) throw badRequest("Enter a valid model year.", { year: "Invalid year" });
    if (input.vehicleClassId) {
      const [cls] = await db.select({ id: vehicleClasses.id }).from(vehicleClasses).where(and(eq(vehicleClasses.id, input.vehicleClassId), eq(vehicleClasses.orgId, ctx.orgId))).limit(1);
      if (!cls) throw badRequest("Unknown vehicle class.", { vehicleClassId: "Unknown class" });
    }
    const values = {
      year: input.year,
      make: input.make,
      model: input.model,
      trim: input.trim,
      bodyStyle: input.bodyStyle,
      vehicleClassId: input.vehicleClassId,
      doors: input.doors,
      color: input.color,
      vin: input.vin?.toUpperCase() ?? null,
      plate: input.plate?.toUpperCase() ?? null,
      unitNumber: input.unitNumber,
      existingTint: input.existingTint,
      notes: input.notes,
    };
    await db.update(vehicles).set(values).where(eq(vehicles.id, before.id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "vehicle.update", entityType: "vehicle", entityId: before.id, summary: `Vehicle updated: ${vehicleLabel(values)}`, before, after: values });
    revalidatePath(`/admin/vehicles/${before.id}`);
    revalidatePath("/admin/vehicles");
    return { message: "Vehicle saved." };
  });
}

export async function reassignVehicle(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid(), customerId: z.string().uuid("Choose the new owner"), reason: zf.optStr(300) }), form, async (input) => {
    const ctx = await staffAction("customers.update");
    const db = await getDb();
    const v = await loadVehicle(db, ctx, input.id);
    if (v.customerId === input.customerId) throw badRequest("That customer already owns this vehicle.", { customerId: "Same owner" });
    const [owner] = await db.select().from(customers).where(and(eq(customers.id, input.customerId), eq(customers.orgId, ctx.orgId))).limit(1);
    if (!owner || owner.deletedAt) throw notFound("Customer");
    if (!canAccessLocation(ctx, owner.locationId)) throw forbidden();
    const [prev] = v.customerId ? await db.select().from(customers).where(eq(customers.id, v.customerId)).limit(1) : [];
    await db.transaction(async (tx) => {
      await tx.update(vehicles).set({ customerId: owner.id, fleetAccountId: owner.fleetAccountId }).where(eq(vehicles.id, v.id));
      const label = vehicleLabel(v);
      await logActivity(tx, { orgId: ctx.orgId, type: "vehicle.reassigned", summary: `${label} transferred in${prev ? ` from ${customerName(prev)}` : ""}`, body: input.reason, customerId: owner.id, userId: ctx.userId });
      if (prev) await logActivity(tx, { orgId: ctx.orgId, type: "vehicle.reassigned", summary: `${label} transferred to ${customerName(owner)}`, body: input.reason, customerId: prev.id, userId: ctx.userId });
      await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: "vehicle.reassign", entityType: "vehicle", entityId: v.id, summary: `${label} reassigned to ${customerName(owner)}`, before: { customerId: v.customerId, fleetAccountId: v.fleetAccountId }, after: { customerId: owner.id, fleetAccountId: owner.fleetAccountId }, reason: input.reason });
    });
    revalidatePath(`/admin/vehicles/${v.id}`);
    return { message: `Vehicle now belongs to ${customerName(owner)}.` };
  });
}
