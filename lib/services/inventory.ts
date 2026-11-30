import { and, eq, sql, gte, desc } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import { domainEvents, filmRolls, inventoryItems, inventoryTransactions, jobs, materialReservations, type InventoryTxnType } from "@/lib/db/schema";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { emitEvent } from "./automation";
import { audit } from "./core";

/** Ledger-based stock: on-hand = Σ quantity of transactions for (item, location). */
export async function onHand(db: DbOrTx, itemId: string, locationId: string) {
  const [r] = await db
    .select({ qty: sql<number>`coalesce(sum(${inventoryTransactions.quantity}), 0)::float8` })
    .from(inventoryTransactions)
    .where(and(eq(inventoryTransactions.itemId, itemId), eq(inventoryTransactions.locationId, locationId)));
  return Number(r?.qty ?? 0);
}

export async function reservedQty(db: DbOrTx, itemId: string) {
  const [r] = await db
    .select({ qty: sql<number>`coalesce(sum(${materialReservations.quantity}), 0)::float8` })
    .from(materialReservations)
    .where(and(eq(materialReservations.itemId, itemId), eq(materialReservations.status, "active")));
  return Number(r?.qty ?? 0);
}

export type TxnInput = {
  orgId: string;
  locationId: string;
  itemId: string;
  rollId?: string | null;
  type: InventoryTxnType;
  /** Signed: receipts positive, consumption negative. */
  quantity: number;
  unitCostCents?: number;
  jobId?: string | null;
  purchaseOrderId?: string | null;
  userId?: string | null;
  reason?: string | null;
  allowNegative?: boolean;
};

export async function postTransaction(db: DbOrTx, t: TxnInput) {
  if (!Number.isFinite(t.quantity) || t.quantity === 0) throw badRequest("Quantity must be non-zero.");
  const [item] = await db.select().from(inventoryItems).where(and(eq(inventoryItems.id, t.itemId), eq(inventoryItems.orgId, t.orgId))).limit(1);
  if (!item) throw notFound("Inventory item");

  let unitCost = t.unitCostCents ?? item.unitCostCents;
  if (t.rollId) {
    const [roll] = await db.select().from(filmRolls).where(and(eq(filmRolls.id, t.rollId), eq(filmRolls.orgId, t.orgId))).limit(1);
    if (!roll) throw notFound("Film roll");
    if (roll.itemId !== item.id) throw badRequest("Roll does not belong to this item.");
    const remaining = roll.remainingFt + t.quantity;
    if (remaining < -0.0001 && !t.allowNegative) throw conflict(`Roll ${roll.code} only has ${roll.remainingFt.toFixed(1)} ft remaining.`);
    if (t.unitCostCents === undefined && roll.originalLengthFt > 0) unitCost = Math.round(roll.costCents / roll.originalLengthFt);
    const clamped = Math.max(0, remaining);
    const status = t.type === "damage" && clamped === 0 ? "damaged" : clamped <= 0.0001 ? "depleted" : t.quantity < 0 ? "in_use" : roll.status === "depleted" ? "in_stock" : roll.status;
    await db.update(filmRolls).set({ remainingFt: clamped, status }).where(eq(filmRolls.id, roll.id));
  }

  if (t.quantity < 0 && !t.allowNegative) {
    const available = await onHand(db, item.id, t.locationId);
    if (available + t.quantity < -0.0001) throw conflict(`Only ${available.toFixed(2)} ${item.unit} of ${item.name} on hand at this location.`);
  }

  const [txn] = await db
    .insert(inventoryTransactions)
    .values({
      orgId: t.orgId,
      locationId: t.locationId,
      itemId: item.id,
      rollId: t.rollId ?? null,
      type: t.type,
      quantity: t.quantity,
      unitCostCents: unitCost,
      totalCostCents: Math.round(Math.abs(t.quantity) * unitCost) * Math.sign(t.quantity),
      jobId: t.jobId ?? null,
      purchaseOrderId: t.purchaseOrderId ?? null,
      userId: t.userId ?? null,
      reason: t.reason ?? null,
    })
    .returning();

  if (t.quantity < 0) await checkLowStock(db, t.orgId, item.id, t.locationId);
  return txn;
}

async function checkLowStock(db: DbOrTx, orgId: string, itemId: string, locationId: string) {
  const [item] = await db.select().from(inventoryItems).where(eq(inventoryItems.id, itemId)).limit(1);
  if (!item || item.reorderPoint <= 0) return;
  const qty = await onHand(db, itemId, locationId);
  if (qty > item.reorderPoint) return;
  const recent = await db
    .select({ id: domainEvents.id })
    .from(domainEvents)
    .where(and(eq(domainEvents.type, "inventory.low_stock"), eq(domainEvents.entityId, itemId), gte(domainEvents.createdAt, new Date(Date.now() - 86400_000))))
    .limit(1);
  if (recent.length) return;
  await emitEvent(db, { orgId, type: "inventory.low_stock", entityType: "inventory_item", entityId: itemId, payload: { itemId, locationId, onHand: qty, reorderPoint: item.reorderPoint, reorderQty: item.reorderQty, itemName: item.name } });
}

/** Consumes material for a job and rolls the cost into the job's actual material cost. */
export async function consumeForJob(db: DbOrTx, input: { orgId: string; jobId: string; itemId: string; rollId?: string | null; quantity: number; userId: string; waste?: number; reason?: string | null }) {
  const [job] = await db.select().from(jobs).where(and(eq(jobs.id, input.jobId), eq(jobs.orgId, input.orgId))).limit(1);
  if (!job) throw notFound("Job");
  if (input.quantity <= 0) throw badRequest("Enter the amount used.");
  const used = await postTransaction(db, { orgId: input.orgId, locationId: job.locationId, itemId: input.itemId, rollId: input.rollId, type: "consume", quantity: -input.quantity, jobId: job.id, userId: input.userId, reason: input.reason ?? "Job usage" });
  let cost = Math.abs(used.totalCostCents);
  if (input.waste && input.waste > 0) {
    const w = await postTransaction(db, { orgId: input.orgId, locationId: job.locationId, itemId: input.itemId, rollId: input.rollId, type: "waste", quantity: -input.waste, jobId: job.id, userId: input.userId, reason: "Cutting waste" });
    cost += Math.abs(w.totalCostCents);
  }
  await db.update(jobs).set({ actualMaterialCents: sql`${jobs.actualMaterialCents} + ${cost}`, updatedAt: new Date() }).where(eq(jobs.id, job.id));
  const [res] = await db.select().from(materialReservations).where(and(eq(materialReservations.jobId, job.id), eq(materialReservations.itemId, input.itemId), eq(materialReservations.status, "active"))).limit(1);
  if (res) await db.update(materialReservations).set({ status: "consumed" }).where(eq(materialReservations.id, res.id));
  return used;
}

export async function reserveForJob(db: DbOrTx, input: { orgId: string; jobId: string; itemId: string; rollId?: string | null; quantity: number }) {
  const [job] = await db.select().from(jobs).where(and(eq(jobs.id, input.jobId), eq(jobs.orgId, input.orgId))).limit(1);
  if (!job) throw notFound("Job");
  const available = (await onHand(db, input.itemId, job.locationId)) - (await reservedQty(db, input.itemId));
  if (available < input.quantity) throw conflict(`Only ${available.toFixed(1)} available after existing reservations.`);
  const [r] = await db.insert(materialReservations).values({ orgId: input.orgId, jobId: job.id, itemId: input.itemId, rollId: input.rollId ?? null, quantity: input.quantity }).returning();
  return r;
}

export async function releaseReservations(db: DbOrTx, jobId: string) {
  await db.update(materialReservations).set({ status: "released" }).where(and(eq(materialReservations.jobId, jobId), eq(materialReservations.status, "active")));
}

export async function adjustStock(db: DbOrTx, input: { orgId: string; userId: string; locationId: string; itemId: string; rollId?: string | null; type: "adjust" | "damage" | "waste" | "return" | "count"; quantity: number; reason: string; allowNegative?: boolean }) {
  if (!input.reason.trim()) throw badRequest("A reason is required for stock adjustments.");
  let qty = input.quantity;
  if (input.type === "count") {
    const current = input.rollId ? (await db.select().from(filmRolls).where(eq(filmRolls.id, input.rollId)).limit(1))[0]?.remainingFt ?? 0 : await onHand(db, input.itemId, input.locationId);
    qty = input.quantity - current;
    if (Math.abs(qty) < 0.0001) return null;
  }
  const txn = await postTransaction(db, { ...input, quantity: qty, allowNegative: input.allowNegative });
  await audit(db, { orgId: input.orgId, userId: input.userId, action: `inventory.${input.type}`, entityType: "inventory_item", entityId: input.itemId, summary: `${input.type} ${qty > 0 ? "+" : ""}${qty.toFixed(2)}`, reason: input.reason });
  return txn;
}

export async function transferStock(db: DbOrTx, input: { orgId: string; userId: string; itemId: string; rollId?: string | null; fromLocationId: string; toLocationId: string; quantity: number }) {
  if (input.fromLocationId === input.toLocationId) throw badRequest("Choose two different locations.");
  if (input.rollId) {
    const [roll] = await db.select().from(filmRolls).where(eq(filmRolls.id, input.rollId)).limit(1);
    if (!roll) throw notFound("Roll");
    await postTransaction(db, { orgId: input.orgId, locationId: input.fromLocationId, itemId: input.itemId, type: "transfer_out", quantity: -roll.remainingFt, userId: input.userId, reason: `Roll ${roll.code} transfer` });
    await postTransaction(db, { orgId: input.orgId, locationId: input.toLocationId, itemId: input.itemId, type: "transfer_in", quantity: roll.remainingFt, userId: input.userId, reason: `Roll ${roll.code} transfer` });
    await db.update(filmRolls).set({ locationId: input.toLocationId }).where(eq(filmRolls.id, roll.id));
    return;
  }
  await postTransaction(db, { orgId: input.orgId, locationId: input.fromLocationId, itemId: input.itemId, type: "transfer_out", quantity: -input.quantity, userId: input.userId });
  await postTransaction(db, { orgId: input.orgId, locationId: input.toLocationId, itemId: input.itemId, type: "transfer_in", quantity: input.quantity, userId: input.userId });
}

export async function stockSummary(db: DbOrTx, orgId: string, locationIds: string[] | null) {
  const rows = await db
    .select({
      itemId: inventoryTransactions.itemId,
      locationId: inventoryTransactions.locationId,
      qty: sql<number>`sum(${inventoryTransactions.quantity})::float8`,
      value: sql<number>`sum(${inventoryTransactions.totalCostCents})::bigint`,
    })
    .from(inventoryTransactions)
    .where(eq(inventoryTransactions.orgId, orgId))
    .groupBy(inventoryTransactions.itemId, inventoryTransactions.locationId);
  return rows.filter((r) => !locationIds || locationIds.includes(r.locationId)).map((r) => ({ ...r, qty: Number(r.qty), value: Number(r.value) }));
}

export async function itemLedger(db: DbOrTx, orgId: string, itemId: string, limit = 100) {
  return db.select().from(inventoryTransactions).where(and(eq(inventoryTransactions.orgId, orgId), eq(inventoryTransactions.itemId, itemId))).orderBy(desc(inventoryTransactions.createdAt)).limit(limit);
}
