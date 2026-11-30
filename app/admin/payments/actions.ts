"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { chargebacks, invoices, paymentAllocations, payments, refunds } from "@/lib/db/schema";
import { staffAction, canAccessLocation } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { audit, logActivity } from "@/lib/services/core";
import { statusFor } from "@/lib/services/billing";
import { formatCents } from "@/lib/money";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";

export async function recordChargebackAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ paymentId: zf.uuid(), amount: zf.money(), reason: zf.req("Reason", 500), providerRef: zf.optStr(120) }), form, async (input) => {
    const ctx = await staffAction("payments.update");
    const db = await getDb();
    const [pay] = await db.select().from(payments).where(and(eq(payments.id, input.paymentId), eq(payments.orgId, ctx.orgId))).limit(1);
    if (!pay) throw notFound("Payment");
    if (!canAccessLocation(ctx, pay.locationId)) throw forbidden();
    if (!["succeeded", "partially_refunded"].includes(pay.status)) throw conflict("Only settled payments can be disputed.");
    if (input.amount <= 0 || input.amount > pay.amountCents) throw badRequest("The disputed amount must be between $0.01 and the payment amount.", { amount: "Invalid amount" });
    await db.transaction(async (tx) => {
      const [cb] = await tx.insert(chargebacks).values({ orgId: ctx.orgId, paymentId: pay.id, amountCents: input.amount, reason: input.reason, providerRef: input.providerRef, status: "open" }).returning();
      await tx.update(payments).set({ status: "disputed" }).where(eq(payments.id, pay.id));
      await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: "payment.chargeback", entityType: "payment", entityId: pay.id, summary: `Chargeback of ${formatCents(input.amount)} recorded`, reason: input.reason, after: { chargebackId: cb.id } });
      await logActivity(tx, { orgId: ctx.orgId, type: "payment.disputed", summary: `Payment of ${formatCents(pay.amountCents)} disputed (${formatCents(input.amount)})`, customerId: pay.customerId, userId: ctx.userId });
    });
    revalidatePath("/admin/payments");
    return { message: "Chargeback recorded. The payment is marked disputed until you record the outcome." };
  });
}

/** Won: payment returns to its settled state. Lost: the disputed amount leaves the books as a refund and reopens the invoice balance. */
export async function resolveChargebackAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ chargebackId: zf.uuid(), outcome: z.enum(["won", "lost"]) }), form, async ({ chargebackId, outcome }) => {
    const ctx = await staffAction("payments.approve");
    const db = await getDb();
    const [cb] = await db.select().from(chargebacks).where(and(eq(chargebacks.id, chargebackId), eq(chargebacks.orgId, ctx.orgId))).limit(1);
    if (!cb) throw notFound("Chargeback");
    if (cb.status !== "open") throw conflict("This chargeback is already resolved.");
    const [pay] = await db.select().from(payments).where(eq(payments.id, cb.paymentId)).limit(1);
    if (!pay) throw notFound("Payment");
    if (!canAccessLocation(ctx, pay.locationId)) throw forbidden();
    await db.transaction(async (tx) => {
      const prior = await tx.select().from(refunds).where(and(eq(refunds.paymentId, pay.id), eq(refunds.status, "succeeded")));
      const refunded = prior.reduce((s, r) => s + r.amountCents, 0);
      await tx.update(chargebacks).set({ status: outcome }).where(eq(chargebacks.id, cb.id));
      if (outcome === "won") {
        await tx.update(payments).set({ status: refunded > 0 ? "partially_refunded" : "succeeded" }).where(eq(payments.id, pay.id));
      } else {
        const amount = Math.min(cb.amountCents, pay.amountCents - refunded);
        const [alloc] = await tx.select().from(paymentAllocations).where(eq(paymentAllocations.paymentId, pay.id)).limit(1);
        if (amount > 0) {
          await tx.insert(refunds).values({ orgId: ctx.orgId, paymentId: pay.id, invoiceId: alloc?.invoiceId ?? null, amountCents: amount, reason: `Chargeback lost${cb.reason ? `: ${cb.reason}` : ""}`, status: "succeeded", providerRef: cb.providerRef, createdBy: ctx.userId });
          if (alloc) {
            const [inv] = await tx.select().from(invoices).where(eq(invoices.id, alloc.invoiceId)).limit(1);
            if (inv) {
              const [upd] = await tx.update(invoices).set({ paidCents: Math.max(0, inv.paidCents - amount), refundedCents: inv.refundedCents + amount, updatedAt: new Date() }).where(eq(invoices.id, inv.id)).returning();
              await tx.update(invoices).set({ status: statusFor(upd) }).where(eq(invoices.id, inv.id));
            }
          }
        }
        await tx.update(payments).set({ status: refunded + amount >= pay.amountCents ? "refunded" : "partially_refunded" }).where(eq(payments.id, pay.id));
      }
      await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: `payment.chargeback_${outcome}`, entityType: "payment", entityId: pay.id, summary: `Chargeback ${outcome} (${formatCents(cb.amountCents)})` });
    });
    revalidatePath("/admin/payments");
    return { message: outcome === "won" ? "Marked won — payment restored." : "Marked lost — recorded as a refund and the invoice balance reopened." };
  });
}
