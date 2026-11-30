"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { filmProducts, filmRolls, inventoryItems, locations, stockLocations, suppliers } from "@/lib/db/schema";
import { staffAction, canAccessLocation, can } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { adjustStock, postTransaction, transferStock } from "@/lib/services/inventory";
import { audit } from "@/lib/services/core";
import { planMaterial } from "@/lib/services/material-planning";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { zonedDateKey } from "@/lib/dates";

function revalidateItem(itemId?: string) {
  revalidatePath("/admin/inventory");
  if (itemId) revalidatePath(`/admin/inventory/items/${itemId}`);
}

const itemSchema = z.object({
  id: zf.optUuid(),
  name: zf.req("Name", 160),
  sku: zf.req("SKU", 60),
  barcode: zf.optStr(80),
  kind: z.enum(["film", "tool", "chemical", "consumable", "accessory", "part"]),
  unit: z.enum(["ft", "sqft", "each", "oz", "box"]),
  filmProductId: zf.optUuid(),
  supplierId: zf.optUuid(),
  unitCost: zf.money(),
  reorderPoint: z.coerce.number().min(0, "Must be 0 or more"),
  reorderQty: z.coerce.number().min(0, "Must be 0 or more"),
  isActive: zf.bool(),
});

export async function saveItemAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(itemSchema, form, async (i) => {
    const ctx = await staffAction(i.id ? "inventory.update" : "inventory.create");
    const db = await getDb();
    if (i.kind === "film" && !i.filmProductId) throw badRequest("Link film stock to a film product so job usage and warranties pick up the right film.", { filmProductId: "Choose the film product" });
    if (i.filmProductId) {
      const [fp] = await db.select({ id: filmProducts.id }).from(filmProducts).where(and(eq(filmProducts.id, i.filmProductId), eq(filmProducts.orgId, ctx.orgId))).limit(1);
      if (!fp) throw badRequest("Unknown film product.", { filmProductId: "Invalid" });
    }
    if (i.supplierId) {
      const [s] = await db.select({ id: suppliers.id }).from(suppliers).where(and(eq(suppliers.id, i.supplierId), eq(suppliers.orgId, ctx.orgId))).limit(1);
      if (!s) throw badRequest("Unknown supplier.", { supplierId: "Invalid" });
    }
    if (i.unitCost < 0) throw badRequest("Unit cost cannot be negative.", { unitCost: "Must be 0 or more" });
    const values = {
      name: i.name,
      sku: i.sku.toUpperCase(),
      barcode: i.barcode,
      kind: i.kind,
      unit: i.unit,
      filmProductId: i.filmProductId,
      supplierId: i.supplierId,
      reorderPoint: i.reorderPoint,
      reorderQty: i.reorderQty,
      isActive: i.id ? i.isActive : true,
      ...(can(ctx, "financials.view") ? { unitCostCents: i.unitCost } : {}),
    };
    if (i.id) {
      const [before] = await db.select().from(inventoryItems).where(and(eq(inventoryItems.id, i.id), eq(inventoryItems.orgId, ctx.orgId))).limit(1);
      if (!before) throw notFound("Item");
      await db.update(inventoryItems).set(values).where(eq(inventoryItems.id, i.id));
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "inventory_item.update", entityType: "inventory_item", entityId: i.id, summary: `${values.name} updated`, before, after: values });
      revalidateItem(i.id);
      return { message: "Item saved.", data: { id: i.id } };
    }
    const [row] = await db.insert(inventoryItems).values({ orgId: ctx.orgId, ...values }).returning();
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "inventory_item.create", entityType: "inventory_item", entityId: row.id, summary: `${row.name} created` });
    revalidateItem();
    return { message: "Item created.", data: { id: row.id } };
  });
}

const signed: Record<string, 1 | -1 | 0> = { adjust: 0, damage: -1, waste: -1, return: -1 };

export async function adjustStockAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({ itemId: zf.uuid(), locationId: zf.uuid(), rollId: zf.optUuid(), type: z.enum(["adjust", "damage", "waste", "return"]), quantity: z.coerce.number().refine((n) => n !== 0, "Enter a non-zero quantity"), reason: zf.req("Reason", 500), allowNegative: zf.bool() }),
    form,
    async (i) => {
      const ctx = await staffAction("inventory.update");
      if (!canAccessLocation(ctx, i.locationId)) throw forbidden();
      if (i.allowNegative && !can(ctx, "inventory.approve")) throw forbidden("Only inventory approvers can allow negative stock.");
      const db = await getDb();
      if (i.rollId) {
        const [roll] = await db.select().from(filmRolls).where(and(eq(filmRolls.id, i.rollId), eq(filmRolls.orgId, ctx.orgId))).limit(1);
        if (!roll || roll.itemId !== i.itemId || roll.locationId !== i.locationId) throw badRequest("That roll isn't this item at this location.", { rollId: "Invalid roll" });
      }
      const qty = signed[i.type] === 0 ? i.quantity : -Math.abs(i.quantity);
      await db.transaction(async (tx) => adjustStock(tx, { orgId: ctx.orgId, userId: ctx.userId, locationId: i.locationId, itemId: i.itemId, rollId: i.rollId, type: i.type, quantity: qty, reason: i.reason, allowNegative: i.allowNegative }));
      revalidateItem(i.itemId);
      return { message: `Stock ${qty > 0 ? "increased" : "reduced"} by ${Math.abs(qty)}.` };
    },
  );
}

export async function transferStockAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ itemId: zf.uuid(), fromLocationId: zf.uuid(), toLocationId: zf.uuid(), rollId: zf.optUuid(), quantity: z.coerce.number().min(0).optional().default(0) }), form, async (i) => {
    const ctx = await staffAction("inventory.update");
    if (!canAccessLocation(ctx, i.fromLocationId) || !canAccessLocation(ctx, i.toLocationId)) throw forbidden();
    if (!i.rollId && !(i.quantity > 0)) throw badRequest("Enter a quantity or choose a roll.", { quantity: "Quantity required" });
    const db = await getDb();
    if (i.rollId) {
      const [roll] = await db.select().from(filmRolls).where(and(eq(filmRolls.id, i.rollId), eq(filmRolls.orgId, ctx.orgId))).limit(1);
      if (!roll || roll.itemId !== i.itemId) throw badRequest("Choose a roll of this item.", { rollId: "Invalid roll" });
      if (roll.locationId !== i.fromLocationId) throw badRequest("That roll isn't at the source location.", { rollId: "Wrong location" });
      if (roll.remainingFt <= 0) throw conflict(`Roll ${roll.code} is empty.`);
    }
    await db.transaction(async (tx) => {
      await transferStock(tx, { orgId: ctx.orgId, userId: ctx.userId, itemId: i.itemId, rollId: i.rollId, fromLocationId: i.fromLocationId, toLocationId: i.toLocationId, quantity: i.quantity });
      if (i.rollId) {
        const [dest] = await tx.select().from(stockLocations).where(and(eq(stockLocations.orgId, ctx.orgId), eq(stockLocations.locationId, i.toLocationId))).limit(1);
        await tx.update(filmRolls).set({ stockLocationId: dest?.id ?? null }).where(eq(filmRolls.id, i.rollId));
      }
      await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: "inventory.transfer", entityType: "inventory_item", entityId: i.itemId, summary: i.rollId ? "Roll transferred between locations" : `Transferred ${i.quantity}`, after: { from: i.fromLocationId, to: i.toLocationId, rollId: i.rollId } });
    });
    revalidateItem(i.itemId);
    return { message: "Transfer recorded." };
  });
}

export async function receiveStockAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({ itemId: zf.uuid(), locationId: zf.uuid(), quantity: z.coerce.number().positive("Enter the quantity received"), unitCost: zf.money(), reason: zf.req("Reason", 300), rollCode: zf.optStr(40), rollWidthIn: z.union([z.literal(""), z.coerce.number().positive()]).optional(), lotNumber: zf.optStr(60) }),
    form,
    async (i) => {
      const ctx = await staffAction("inventory.update");
      if (!canAccessLocation(ctx, i.locationId)) throw forbidden();
      const db = await getDb();
      const [item] = await db.select().from(inventoryItems).where(and(eq(inventoryItems.id, i.itemId), eq(inventoryItems.orgId, ctx.orgId))).limit(1);
      if (!item) throw notFound("Item");
      const [loc] = await db.select().from(locations).where(and(eq(locations.id, i.locationId), eq(locations.orgId, ctx.orgId))).limit(1);
      if (!loc) throw notFound("Location");
      const unitCostCents = can(ctx, "financials.view") && i.unitCost > 0 ? i.unitCost : item.unitCostCents;
      const created = await db.transaction(async (tx) => {
        let rollId: string | null = null;
        if (item.kind === "film" && i.rollCode) {
          const [stock] = await tx.select().from(stockLocations).where(and(eq(stockLocations.orgId, ctx.orgId), eq(stockLocations.locationId, loc.id))).limit(1);
          const [roll] = await tx
            .insert(filmRolls)
            .values({ orgId: ctx.orgId, locationId: loc.id, itemId: item.id, stockLocationId: stock?.id ?? null, code: i.rollCode.toUpperCase(), widthIn: typeof i.rollWidthIn === "number" ? i.rollWidthIn : 60, originalLengthFt: i.quantity, remainingFt: 0, lotNumber: i.lotNumber, supplierId: item.supplierId, purchaseDate: zonedDateKey(new Date(), loc.timezone), costCents: Math.round(unitCostCents * i.quantity) })
            .returning();
          rollId = roll.id;
        }
        await postTransaction(tx, { orgId: ctx.orgId, locationId: loc.id, itemId: item.id, rollId, type: "receive", quantity: i.quantity, unitCostCents, userId: ctx.userId, reason: i.reason });
        await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: "inventory.receive_manual", entityType: "inventory_item", entityId: item.id, summary: `Received ${i.quantity} ${item.unit} without a PO${i.rollCode ? ` as roll ${i.rollCode.toUpperCase()}` : ""}`, reason: i.reason });
        return rollId;
      });
      revalidateItem(item.id);
      return { message: created ? `Received as roll ${i.rollCode!.toUpperCase()}.` : `Received ${i.quantity} ${item.unit}.` };
    },
  );
}

/** Physical count: every changed line becomes a "count" adjustment with a shared reason. */
export async function submitCountAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ locationId: zf.uuid(), note: zf.optStr(300) }), form, async ({ locationId, note }) => {
    const ctx = await staffAction("inventory.update");
    if (!canAccessLocation(ctx, locationId)) throw forbidden();
    const db = await getDb();
    const lines: { itemId: string; rollId: string | null; counted: number }[] = [];
    for (const [k, v] of form.entries()) {
      const raw = String(v).trim();
      if (raw === "") continue;
      const counted = Number(raw);
      if (!Number.isFinite(counted) || counted < 0) throw badRequest("Counts must be zero or more.");
      if (k.startsWith("item:")) lines.push({ itemId: k.slice(5), rollId: null, counted });
      else if (k.startsWith("roll:")) {
        const [, rollId, itemId] = k.split(":");
        lines.push({ itemId, rollId, counted });
      }
    }
    if (!lines.length) throw badRequest("Enter at least one counted quantity.");
    const reason = note ? `Physical count — ${note}` : "Physical count";
    const variances = await db.transaction(async (tx) => {
      const out: { label: string; before: number; after: number; diff: number }[] = [];
      for (const l of lines) {
        const [item] = await tx.select().from(inventoryItems).where(and(eq(inventoryItems.id, l.itemId), eq(inventoryItems.orgId, ctx.orgId))).limit(1);
        if (!item) continue;
        let label = item.name;
        if (l.rollId) {
          const [roll] = await tx.select().from(filmRolls).where(and(eq(filmRolls.id, l.rollId), eq(filmRolls.orgId, ctx.orgId), eq(filmRolls.locationId, locationId))).limit(1);
          if (!roll) continue;
          label = `${roll.code} · ${item.name}`;
        }
        const txn = await adjustStock(tx, { orgId: ctx.orgId, userId: ctx.userId, locationId, itemId: item.id, rollId: l.rollId, type: "count", quantity: l.counted, reason, allowNegative: true });
        if (txn) out.push({ label, before: Math.round((l.counted - txn.quantity) * 100) / 100, after: l.counted, diff: Math.round(txn.quantity * 100) / 100 });
      }
      return out;
    });
    revalidateItem();
    return { message: variances.length ? `Count posted — ${variances.length} line${variances.length === 1 ? "" : "s"} adjusted.` : "Count matched the system — no adjustments needed.", data: { variances } };
  });
}

export async function planMaterialAction(input: { windows: { label: string; widthIn: number; heightIn: number; quantity: number }[]; filmProductId: string | null; rollWidthsIn: number[]; costPerLinearFtCents: number; wastePct: number; trimIn: number }) {
  const ctx = await staffAction("inventory.view");
  const db = await getDb();
  let film = { name: "Custom", rollWidthsIn: input.rollWidthsIn, costPerLinearFtCents: input.costPerLinearFtCents };
  if (input.filmProductId) {
    const [fp] = await db.select().from(filmProducts).where(and(eq(filmProducts.id, input.filmProductId), eq(filmProducts.orgId, ctx.orgId))).limit(1);
    if (fp) film = { name: fp.name, rollWidthsIn: input.rollWidthsIn.length ? input.rollWidthsIn : fp.rollWidthsIn, costPerLinearFtCents: fp.costPerLinearFtCents };
  }
  const windows = input.windows
    .map((w) => ({ label: String(w.label ?? "").slice(0, 60), widthIn: Number(w.widthIn), heightIn: Number(w.heightIn), quantity: Math.round(Number(w.quantity)) }))
    .filter((w) => w.widthIn > 0 && w.heightIn > 0 && w.quantity > 0 && w.widthIn < 1000 && w.heightIn < 1000 && w.quantity < 1000);
  if (!windows.length) return { ok: false as const, error: "Add at least one window with width, height and quantity." };
  const result = planMaterial(windows, film, { wasteBps: Math.round(Math.min(Math.max(input.wastePct, 0), 100) * 100), trimAllowanceIn: Math.min(Math.max(input.trimIn, 0), 12) });
  const showCost = can(ctx, "financials.view");
  return { ok: true as const, film: film.name, result: { ...result, estimatedCostCents: showCost ? result.estimatedCostCents : null } };
}
