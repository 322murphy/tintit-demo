"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, type DbOrTx } from "@/lib/db";
import { customers, properties, propertyWindows } from "@/lib/db/schema";
import { staffAction, canAccessLocation, type Ctx } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { audit, logActivity } from "@/lib/services/core";
import { forbidden, notFound } from "@/lib/errors";
import { GLASS_TYPES } from "@/lib/catalog/labels";

async function loadProperty(db: DbOrTx, ctx: Ctx, id: string) {
  const [row] = await db.select({ p: properties, loc: customers.locationId }).from(properties).innerJoin(customers, eq(customers.id, properties.customerId)).where(and(eq(properties.id, id), eq(properties.orgId, ctx.orgId))).limit(1);
  if (!row) throw notFound("Property");
  if (!canAccessLocation(ctx, row.loc)) throw forbidden();
  return row.p;
}

const propertySchema = z.object({
  id: zf.optUuid(),
  customerId: z.string().uuid("Choose the customer"),
  name: zf.req("Property name", 120),
  kind: z.enum(["residential", "commercial"]),
  addressLine1: zf.optStr(200),
  city: zf.optStr(80),
  state: zf.optStr(40),
  postalCode: zf.optStr(20),
  buildings: zf.int(1, 500),
  floors: zf.int(1, 200),
  accessNotes: zf.optStr(2000),
  notes: zf.optStr(4000),
});

export async function saveProperty(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(propertySchema, form, async (input) => {
    const ctx = await staffAction("customers.update");
    const db = await getDb();
    const [c] = await db.select().from(customers).where(and(eq(customers.id, input.customerId), eq(customers.orgId, ctx.orgId))).limit(1);
    if (!c || c.deletedAt) throw notFound("Customer");
    if (!canAccessLocation(ctx, c.locationId)) throw forbidden();
    const values = { customerId: c.id, name: input.name, kind: input.kind, addressLine1: input.addressLine1, city: input.city, state: input.state, postalCode: input.postalCode, buildings: input.buildings, floors: input.floors, accessNotes: input.accessNotes, notes: input.notes };
    if (input.id) {
      const before = await loadProperty(db, ctx, input.id);
      await db.update(properties).set(values).where(eq(properties.id, before.id));
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "property.update", entityType: "property", entityId: before.id, summary: `Property updated: ${input.name}`, before, after: values });
      revalidatePath(`/admin/properties/${before.id}`);
      return { message: "Property saved.", data: { id: before.id } };
    }
    const [created] = await db.insert(properties).values({ orgId: ctx.orgId, ...values }).returning();
    await logActivity(db, { orgId: ctx.orgId, type: "property.added", summary: `Property added: ${input.name}`, customerId: c.id, userId: ctx.userId });
    revalidatePath("/admin/properties");
    revalidatePath(`/admin/customers/${c.id}`);
    return { message: "Property created.", data: { id: created.id } };
  });
}

const GLASS_VALUES = GLASS_TYPES.map((g) => g.value) as [string, ...string[]];

const windowSchema = z.object({
  id: zf.optUuid(),
  propertyId: zf.uuid(),
  building: zf.optStr(40),
  floor: zf.optStr(20),
  room: zf.req("Room", 80),
  label: zf.optStr(80),
  widthIn: z.coerce.number({ invalid_type_error: "Enter a width" }).positive("Width must be greater than 0").max(600, "Max 600 in"),
  heightIn: z.coerce.number({ invalid_type_error: "Enter a height" }).positive("Height must be greater than 0").max(600, "Max 600 in"),
  quantity: zf.int(1, 500),
  glassType: z.enum(GLASS_VALUES),
  orientation: z.enum(["", "N", "NE", "E", "SE", "S", "SW", "W", "NW"]).transform((v) => v || null),
  existingFilm: zf.bool(),
  condition: zf.optStr(120),
  accessRequirement: z.enum(["none", "ladder", "lift", "scaffold"]),
  notes: zf.optStr(500),
});

export async function saveWindow(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(windowSchema, form, async (input) => {
    const ctx = await staffAction("customers.update");
    const db = await getDb();
    const p = await loadProperty(db, ctx, input.propertyId);
    const values = {
      building: input.building,
      floor: input.floor,
      room: input.room,
      label: input.label,
      widthIn: Math.round(input.widthIn * 100) / 100,
      heightIn: Math.round(input.heightIn * 100) / 100,
      quantity: input.quantity,
      glassType: input.glassType,
      orientation: input.orientation,
      existingFilm: input.existingFilm,
      condition: input.condition,
      accessRequirement: input.accessRequirement,
      notes: input.notes,
    };
    if (input.id) {
      const res = await db.update(propertyWindows).set(values).where(and(eq(propertyWindows.id, input.id), eq(propertyWindows.propertyId, p.id), eq(propertyWindows.orgId, ctx.orgId))).returning({ id: propertyWindows.id });
      if (!res.length) throw notFound("Window");
    } else {
      await db.insert(propertyWindows).values({ orgId: ctx.orgId, propertyId: p.id, ...values });
    }
    revalidatePath(`/admin/properties/${p.id}`);
    return { message: input.id ? "Window updated." : "Window added." };
  });
}

export async function deleteWindow(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid(), propertyId: zf.uuid() }), form, async ({ id, propertyId }) => {
    const ctx = await staffAction("customers.update");
    const db = await getDb();
    const p = await loadProperty(db, ctx, propertyId);
    const res = await db.delete(propertyWindows).where(and(eq(propertyWindows.id, id), eq(propertyWindows.propertyId, p.id), eq(propertyWindows.orgId, ctx.orgId))).returning();
    if (!res.length) throw notFound("Window");
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "property.window_delete", entityType: "property", entityId: p.id, summary: `Window measurement removed: ${res[0].room}${res[0].label ? ` (${res[0].label})` : ""}`, before: res[0] });
    revalidatePath(`/admin/properties/${p.id}`);
    return { message: "Window removed." };
  });
}
