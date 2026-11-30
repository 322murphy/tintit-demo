import { and, asc, eq, sql } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import { filmRolls, inventoryItems, locations, purchaseOrderItems, purchaseOrders, receivingRecords, stockLocations, suppliers } from "@/lib/db/schema";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { sendEmail, brandedEmailHtml } from "@/lib/integrations/email";
import { formatCents } from "@/lib/money";
import { zonedDateKey } from "@/lib/dates";
import { getSetting } from "@/lib/settings";
import { audit, nextNumber } from "./core";
import { postTransaction } from "./inventory";

type Actor = { orgId: string; userId: string };
export type PoStatus = (typeof purchaseOrders.$inferSelect)["status"];

export const PO_STATUS_LABELS: Record<PoStatus, string> = {
  draft: "Draft",
  pending_approval: "Pending approval",
  approved: "Approved",
  sent: "Sent to supplier",
  partial: "Partially received",
  received: "Received",
  cancelled: "Cancelled",
};

export type PoLineInput = { itemId: string; description: string; quantity: number; unitCostCents: number; rollWidthIn?: number | null; rollLengthFt?: number | null };

export async function getPo(db: DbOrTx, orgId: string, poId: string) {
  const [po] = await db.select().from(purchaseOrders).where(and(eq(purchaseOrders.id, poId), eq(purchaseOrders.orgId, orgId))).limit(1);
  if (!po) throw notFound("Purchase order");
  return po;
}

export async function createPurchaseOrder(db: DbOrTx, actor: Actor, input: { supplierId: string; locationId: string; expectedOn: string | null; notes: string | null; lines: PoLineInput[] }) {
  if (!input.lines.length) throw badRequest("Add at least one line item.");
  const [supplier] = await db.select().from(suppliers).where(and(eq(suppliers.id, input.supplierId), eq(suppliers.orgId, actor.orgId))).limit(1);
  if (!supplier) throw notFound("Supplier");
  const [loc] = await db.select({ id: locations.id }).from(locations).where(and(eq(locations.id, input.locationId), eq(locations.orgId, actor.orgId))).limit(1);
  if (!loc) throw notFound("Location");
  const items = await db.select().from(inventoryItems).where(eq(inventoryItems.orgId, actor.orgId));
  for (const l of input.lines) {
    const item = items.find((i) => i.id === l.itemId);
    if (!item) throw badRequest("One of the line items no longer exists.");
    if (!(l.quantity > 0)) throw badRequest(`Enter a quantity for ${item.name}.`);
    if (l.unitCostCents < 0) throw badRequest(`Unit cost for ${item.name} cannot be negative.`);
    if (l.rollLengthFt && l.quantity % l.rollLengthFt !== 0) throw badRequest(`${item.name}: quantity (${l.quantity} ft) must be a whole number of ${l.rollLengthFt} ft rolls.`);
  }
  const subtotalCents = input.lines.reduce((s, l) => s + Math.round(l.quantity * l.unitCostCents), 0);
  const [po] = await db
    .insert(purchaseOrders)
    .values({ orgId: actor.orgId, locationId: loc.id, number: await nextNumber(db, actor.orgId, "purchase_order"), supplierId: supplier.id, status: "draft", expectedOn: input.expectedOn, subtotalCents, notes: input.notes, createdBy: actor.userId })
    .returning();
  await db.insert(purchaseOrderItems).values(
    input.lines.map((l) => ({ purchaseOrderId: po.id, itemId: l.itemId, description: l.description, quantityOrdered: l.quantity, unitCostCents: l.unitCostCents, rollWidthIn: l.rollWidthIn ?? null, rollLengthFt: l.rollLengthFt ?? null })),
  );
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "purchase_order.create", entityType: "purchase_order", entityId: po.id, summary: `${po.number} created (${formatCents(subtotalCents)})` });
  return po;
}

async function setStatus(db: DbOrTx, actor: Actor, poId: string, from: PoStatus[], to: PoStatus, extra: Partial<typeof purchaseOrders.$inferInsert> = {}, reason?: string | null) {
  const po = await getPo(db, actor.orgId, poId);
  if (!from.includes(po.status)) throw conflict(`${po.number} is ${PO_STATUS_LABELS[po.status].toLowerCase()} and cannot move to ${PO_STATUS_LABELS[to].toLowerCase()}.`);
  await db.update(purchaseOrders).set({ status: to, ...extra }).where(eq(purchaseOrders.id, po.id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: `purchase_order.${to}`, entityType: "purchase_order", entityId: po.id, summary: `${po.number}: ${PO_STATUS_LABELS[po.status]} → ${PO_STATUS_LABELS[to]}`, reason: reason ?? null });
  return po;
}

export const submitPo = (db: DbOrTx, actor: Actor, poId: string) => setStatus(db, actor, poId, ["draft"], "pending_approval");
export const approvePo = (db: DbOrTx, actor: Actor, poId: string) => setStatus(db, actor, poId, ["pending_approval"], "approved", { approvedBy: actor.userId, approvedAt: new Date() });
export const returnPoToDraft = (db: DbOrTx, actor: Actor, poId: string, reason: string) => setStatus(db, actor, poId, ["pending_approval"], "draft", {}, reason);

export async function cancelPo(db: DbOrTx, actor: Actor, poId: string, reason: string) {
  if (!reason.trim()) throw badRequest("A cancellation reason is required.", { reason: "Reason required" });
  const items = await db.select().from(purchaseOrderItems).where(eq(purchaseOrderItems.purchaseOrderId, poId));
  if (items.some((i) => i.quantityReceived > 0)) throw conflict("Stock has already been received on this order. Close it out instead of cancelling.");
  return setStatus(db, actor, poId, ["draft", "pending_approval", "approved", "sent"], "cancelled", {}, reason);
}

export async function setSupplierInvoiceRef(db: DbOrTx, actor: Actor, poId: string, ref: string | null) {
  const po = await getPo(db, actor.orgId, poId);
  await db.update(purchaseOrders).set({ supplierInvoiceRef: ref }).where(eq(purchaseOrders.id, po.id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "purchase_order.invoice_ref", entityType: "purchase_order", entityId: po.id, summary: `${po.number}: supplier invoice ${ref ?? "cleared"}` });
}

export function poSummaryText(po: typeof purchaseOrders.$inferSelect, lines: (typeof purchaseOrderItems.$inferSelect)[], ctx: { companyName: string; supplierName: string; shipTo: string }) {
  const rows = lines.map((l) => `- ${l.description}: ${l.quantityOrdered} @ ${formatCents(l.unitCostCents)} = ${formatCents(Math.round(l.quantityOrdered * l.unitCostCents))}`);
  return [
    `Purchase order ${po.number} from ${ctx.companyName}`,
    `To: ${ctx.supplierName}`,
    `Ship to: ${ctx.shipTo}`,
    po.expectedOn ? `Requested delivery: ${po.expectedOn}` : null,
    "",
    ...rows,
    "",
    `Subtotal: ${formatCents(po.subtotalCents)}`,
    po.notes ? `\nNotes: ${po.notes}` : null,
    "",
    "Please confirm receipt of this order and the expected ship date.",
  ]
    .filter((l) => l !== null)
    .join("\n");
}

/** Marks the PO as sent; optionally emails the supplier. The email result is reported honestly. */
export async function markPoSent(db: DbOrTx, actor: Actor, poId: string, opts: { email: boolean }) {
  const po = await getPo(db, actor.orgId, poId);
  if (po.status !== "approved") throw conflict("Only approved purchase orders can be sent.");
  let email: "sent" | "failed" | "not_configured" | "no_address" | "skipped" = "skipped";
  let emailError: string | undefined;
  if (opts.email) {
    const [supplier] = await db.select().from(suppliers).where(eq(suppliers.id, po.supplierId)).limit(1);
    if (!supplier?.email) email = "no_address";
    else {
      const lines = await db.select().from(purchaseOrderItems).where(eq(purchaseOrderItems.purchaseOrderId, po.id)).orderBy(asc(purchaseOrderItems.description));
      const [loc] = await db.select().from(locations).where(eq(locations.id, po.locationId)).limit(1);
      const company = await getSetting(db, actor.orgId, "company");
      const shipTo = [loc?.name, loc?.addressLine1, loc?.city, loc?.state, loc?.postalCode].filter(Boolean).join(", ");
      const text = poSummaryText(po, lines, { companyName: company.name, supplierName: supplier.name, shipTo });
      const res = await sendEmail({ to: supplier.email, subject: `Purchase order ${po.number} — ${company.name}`, text, html: brandedEmailHtml({ companyName: company.name, body: text }), replyTo: company.email || undefined });
      email = res.status;
      emailError = res.error;
    }
  }
  await setStatus(db, actor, poId, ["approved"], "sent", { sentAt: new Date() });
  return { email, emailError };
}

async function nextRollCode(db: DbOrTx, orgId: string) {
  const [row] = await db
    .select({ max: sql<number | null>`max((substring(${filmRolls.code} from 3))::int)` })
    .from(filmRolls)
    .where(and(eq(filmRolls.orgId, orgId), sql`${filmRolls.code} ~ '^R-[0-9]+$'`));
  return Number(row?.max ?? 100) + 1;
}

export type ReceiveLine = { poItemId: string; quantity: number; lotNumber?: string | null; rollCodes?: string[] | null };

/**
 * Receives stock against a PO. Film lines with a roll length create one roll
 * per roll received plus a receive transaction per roll; other lines post a
 * single receive transaction. Must run inside a transaction.
 */
export async function receivePo(db: DbOrTx, actor: Actor, poId: string, lines: ReceiveLine[], notes: string | null) {
  const po = await getPo(db, actor.orgId, poId);
  if (!["approved", "sent", "partial"].includes(po.status)) throw conflict("Approve and send the order before receiving stock.");
  const poItems = await db.select().from(purchaseOrderItems).where(eq(purchaseOrderItems.purchaseOrderId, po.id));
  const work = lines.filter((l) => l.quantity > 0);
  if (!work.length) throw badRequest("Enter the quantity received for at least one line.");
  const [stockLoc] = await db.select().from(stockLocations).where(and(eq(stockLocations.orgId, actor.orgId), eq(stockLocations.locationId, po.locationId))).limit(1);
  const [loc] = await db.select().from(locations).where(eq(locations.id, po.locationId)).limit(1);
  const today = zonedDateKey(new Date(), loc?.timezone ?? "America/Chicago");
  let nextCode = await nextRollCode(db, actor.orgId);
  const createdRolls: string[] = [];

  for (const line of work) {
    const pi = poItems.find((p) => p.id === line.poItemId);
    if (!pi) throw badRequest("A line on this receipt does not belong to the order.");
    const outstanding = pi.quantityOrdered - pi.quantityReceived;
    if (line.quantity > outstanding + 0.0001) throw conflict(`${pi.description}: only ${outstanding} outstanding.`);
    const [item] = await db.select().from(inventoryItems).where(eq(inventoryItems.id, pi.itemId)).limit(1);
    if (!item) throw notFound("Inventory item");

    if (item.kind === "film" && pi.rollLengthFt && pi.rollLengthFt > 0) {
      const rolls = line.quantity / pi.rollLengthFt;
      if (!Number.isInteger(Math.round(rolls * 1000) / 1000)) throw badRequest(`${pi.description}: receive whole rolls (${pi.rollLengthFt} ft each).`);
      for (let n = 0; n < Math.round(rolls); n++) {
        const manual = line.rollCodes?.[n]?.trim();
        const code = manual || `R-${nextCode++}`;
        const [roll] = await db
          .insert(filmRolls)
          .values({
            orgId: actor.orgId,
            locationId: po.locationId,
            itemId: item.id,
            stockLocationId: stockLoc?.id ?? null,
            code,
            widthIn: pi.rollWidthIn ?? 60,
            originalLengthFt: pi.rollLengthFt,
            remainingFt: 0,
            lotNumber: line.lotNumber ?? null,
            supplierId: po.supplierId,
            purchaseDate: today,
            costCents: Math.round(pi.unitCostCents * pi.rollLengthFt),
          })
          .returning();
        await postTransaction(db, { orgId: actor.orgId, locationId: po.locationId, itemId: item.id, rollId: roll.id, type: "receive", quantity: pi.rollLengthFt, unitCostCents: pi.unitCostCents, purchaseOrderId: po.id, userId: actor.userId, reason: `Received on ${po.number}` });
        createdRolls.push(roll.code);
      }
    } else {
      await postTransaction(db, { orgId: actor.orgId, locationId: po.locationId, itemId: item.id, type: "receive", quantity: line.quantity, unitCostCents: pi.unitCostCents, purchaseOrderId: po.id, userId: actor.userId, reason: `Received on ${po.number}` });
    }
    await db.insert(receivingRecords).values({ orgId: actor.orgId, purchaseOrderId: po.id, purchaseOrderItemId: pi.id, quantity: line.quantity, receivedBy: actor.userId, notes: [notes, line.lotNumber ? `Lot ${line.lotNumber}` : null].filter(Boolean).join(" · ") || null });
    await db.update(purchaseOrderItems).set({ quantityReceived: pi.quantityReceived + line.quantity }).where(eq(purchaseOrderItems.id, pi.id));
    pi.quantityReceived += line.quantity;
    if (pi.unitCostCents !== item.unitCostCents) await db.update(inventoryItems).set({ unitCostCents: pi.unitCostCents }).where(eq(inventoryItems.id, item.id));
  }

  const complete = poItems.every((p) => p.quantityReceived >= p.quantityOrdered - 0.0001);
  const status: PoStatus = complete ? "received" : "partial";
  await db.update(purchaseOrders).set({ status }).where(eq(purchaseOrders.id, po.id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "purchase_order.receive", entityType: "purchase_order", entityId: po.id, summary: `${po.number}: received ${work.length} line(s)${createdRolls.length ? `, rolls ${createdRolls.join(", ")}` : ""} → ${PO_STATUS_LABELS[status]}` });
  return { status, rolls: createdRolls };
}

/* ───────────────────────────── Suppliers ───────────────────────────── */

export type SupplierInput = {
  name: string;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  paymentTerms: string | null;
  leadTimeDays: number;
  minOrderCents: number;
  notes: string | null;
  isActive: boolean;
};

export async function saveSupplier(db: DbOrTx, actor: Actor, id: string | null, input: SupplierInput) {
  if (id) {
    const [before] = await db.select().from(suppliers).where(and(eq(suppliers.id, id), eq(suppliers.orgId, actor.orgId))).limit(1);
    if (!before) throw notFound("Supplier");
    await db.update(suppliers).set(input).where(eq(suppliers.id, id));
    await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "supplier.update", entityType: "supplier", entityId: id, summary: `Supplier ${input.name} updated`, before, after: input });
    return { ...before, ...input };
  }
  const [row] = await db.insert(suppliers).values({ orgId: actor.orgId, ...input }).returning();
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "supplier.create", entityType: "supplier", entityId: row.id, summary: `Supplier ${input.name} created` });
  return row;
}
