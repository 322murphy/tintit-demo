"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { staffAction, canAccessLocation, type Ctx } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { approvePo, cancelPo, createPurchaseOrder, getPo, markPoSent, receivePo, returnPoToDraft, setSupplierInvoiceRef, submitPo } from "@/lib/services/purchasing";
import { badRequest, forbidden } from "@/lib/errors";
import type { DbOrTx } from "@/lib/db";

async function scopedPo(db: DbOrTx, ctx: Ctx, id: string) {
  const po = await getPo(db, ctx.orgId, id);
  if (!canAccessLocation(ctx, po.locationId)) throw forbidden();
  return po;
}

function revalidate(id?: string) {
  revalidatePath("/admin/purchase-orders");
  if (id) revalidatePath(`/admin/purchase-orders/${id}`);
  revalidatePath("/admin/inventory");
}

const lineSchema = z.object({
  itemId: z.string().uuid("Choose an item"),
  description: z.string().trim().min(1, "Description required").max(300),
  quantity: z.coerce.number().positive("Quantity must be more than 0"),
  unitCostCents: z.coerce.number().int().min(0),
  rollWidthIn: z.coerce.number().positive().nullable().optional(),
  rollLengthFt: z.coerce.number().positive().nullable().optional(),
});

export async function createPoAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({ supplierId: z.string().uuid("Choose a supplier"), locationId: zf.uuid(), expectedOn: zf.optDate(), notes: zf.optStr(2000), lines: z.string().min(2, "Add at least one line"), submit: zf.bool() }),
    form,
    async (i) => {
      const ctx = await staffAction("purchasing.create");
      if (!canAccessLocation(ctx, i.locationId)) throw forbidden();
      let raw: unknown;
      try {
        raw = JSON.parse(i.lines);
      } catch {
        throw badRequest("Line items could not be read.");
      }
      const parsed = z.array(lineSchema).min(1, "Add at least one line item").max(100).safeParse(raw);
      if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? "Check the line items.", { lines: parsed.error.issues[0]?.message ?? "Invalid lines" });
      const db = await getDb();
      const po = await db.transaction(async (tx) => {
        const created = await createPurchaseOrder(tx, ctx, { supplierId: i.supplierId, locationId: i.locationId, expectedOn: i.expectedOn, notes: i.notes, lines: parsed.data.map((l) => ({ ...l, rollWidthIn: l.rollWidthIn ?? null, rollLengthFt: l.rollLengthFt ?? null })) });
        if (i.submit) await submitPo(tx, ctx, created.id);
        return created;
      });
      revalidate();
      return { message: `${po.number} created.`, data: { id: po.id } };
    },
  );
}

const simple = (perm: "purchasing.update" | "purchasing.approve", fn: (db: DbOrTx, ctx: Ctx, id: string) => Promise<unknown>, message: string) =>
  async function (_prev: ActionState, form: FormData): Promise<ActionState> {
    return runAction(z.object({ poId: zf.uuid() }), form, async ({ poId }) => {
      const ctx = await staffAction(perm);
      const db = await getDb();
      await scopedPo(db, ctx, poId);
      await db.transaction(async (tx) => fn(tx, ctx, poId));
      revalidate(poId);
      return { message };
    });
  };

export async function submitPoAction(prev: ActionState, form: FormData) {
  return simple("purchasing.update", submitPo, "Submitted for approval.")(prev, form);
}

export async function approvePoAction(prev: ActionState, form: FormData) {
  return simple("purchasing.approve", approvePo, "Purchase order approved.")(prev, form);
}

export async function returnPoAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ poId: zf.uuid(), reason: zf.req("Reason", 500) }), form, async ({ poId, reason }) => {
    const ctx = await staffAction("purchasing.approve");
    const db = await getDb();
    await scopedPo(db, ctx, poId);
    await db.transaction(async (tx) => returnPoToDraft(tx, ctx, poId, reason));
    revalidate(poId);
    return { message: "Returned to draft." };
  });
}

export async function sendPoAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ poId: zf.uuid(), email: zf.bool() }), form, async ({ poId, email }) => {
    const ctx = await staffAction("purchasing.update");
    const db = await getDb();
    await scopedPo(db, ctx, poId);
    const res = await db.transaction(async (tx) => markPoSent(tx, ctx, poId, { email }));
    revalidate(poId);
    const note =
      res.email === "sent"
        ? "Marked as sent and emailed to the supplier."
        : res.email === "not_configured"
          ? "Marked as sent. Email was NOT sent — the email provider isn't configured (Settings → Integrations). Send the PDF/print view manually."
          : res.email === "no_address"
            ? "Marked as sent. The supplier has no email address on file, so nothing was emailed."
            : res.email === "failed"
              ? `Marked as sent, but the email failed: ${res.emailError ?? "unknown error"}. Send it manually.`
              : "Marked as sent.";
    return { message: note, data: { email: res.email } };
  });
}

export async function receivePoAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ poId: zf.uuid(), notes: zf.optStr(500) }), form, async ({ poId, notes }) => {
    const ctx = await staffAction(["purchasing.update", "inventory.update"]);
    const db = await getDb();
    await scopedPo(db, ctx, poId);
    const lines: { poItemId: string; quantity: number; lotNumber: string | null; rollCodes: string[] }[] = [];
    for (const [k, v] of form.entries()) {
      if (!k.startsWith("qty:")) continue;
      const id = k.slice(4);
      const raw = String(v).trim();
      if (!raw) continue;
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) throw badRequest("Quantities must be zero or more.", { [k]: "Invalid" });
      const mode = String(form.get(`mode:${id}`) ?? "qty");
      const length = Number(form.get(`len:${id}`) ?? 0);
      const quantity = mode === "rolls" ? n * length : n;
      if (mode === "rolls" && !Number.isInteger(n)) throw badRequest("Receive whole rolls.", { [k]: "Whole rolls only" });
      const codes = String(form.get(`codes:${id}`) ?? "")
        .split(/[,\s]+/)
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean);
      if (quantity > 0) lines.push({ poItemId: id, quantity, lotNumber: String(form.get(`lot:${id}`) ?? "").trim().slice(0, 60) || null, rollCodes: codes });
    }
    const res = await db.transaction(async (tx) => receivePo(tx, ctx, poId, lines, notes));
    revalidate(poId);
    return { message: `Received.${res.rolls.length ? ` Created rolls ${res.rolls.join(", ")}.` : ""} Order is now ${res.status === "received" ? "fully received" : "partially received"}.`, data: { rolls: res.rolls } };
  });
}

export async function cancelPoAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ poId: zf.uuid(), reason: zf.req("Reason", 500) }), form, async ({ poId, reason }) => {
    const ctx = await staffAction("purchasing.update");
    const db = await getDb();
    await scopedPo(db, ctx, poId);
    await db.transaction(async (tx) => cancelPo(tx, ctx, poId, reason));
    revalidate(poId);
    return { message: "Purchase order cancelled." };
  });
}

export async function invoiceRefAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ poId: zf.uuid(), supplierInvoiceRef: zf.optStr(80) }), form, async ({ poId, supplierInvoiceRef }) => {
    const ctx = await staffAction("purchasing.update");
    const db = await getDb();
    await scopedPo(db, ctx, poId);
    await setSupplierInvoiceRef(db, ctx, poId, supplierInvoiceRef);
    revalidate(poId);
    return { message: "Supplier invoice reference saved." };
  });
}
