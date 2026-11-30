"use server";

import { redirect } from "next/navigation";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { appointments, invoices } from "@/lib/db/schema";
import { clientIp } from "@/lib/auth/session";
import { issueToken, resolveToken } from "@/lib/auth/tokens";
import { rateLimit } from "@/lib/rate-limit";
import { runAction, zf, type ActionState } from "@/lib/action";
import { AppError, badRequest } from "@/lib/errors";
import { balanceOf, startCheckout } from "@/lib/services/billing";
import { paymentProvider } from "@/lib/integrations/payments";
import { formatCents } from "@/lib/money";

/** Sandbox checkout pages need the guest token to send the customer back to this invoice. */
function checkoutUrl(checkout: { provider: "stripe" | "sandbox"; url: string }, returnToken: string) {
  return checkout.provider === "sandbox" ? `${checkout.url}?return=${encodeURIComponent(returnToken)}` : checkout.url;
}

export async function startInvoicePayment(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ token: z.string().min(16).max(128), amount: zf.money().optional() }), form, async (input) => {
    const ip = await clientIp();
    if (!rateLimit(`pay:${ip}`, 12, 10 * 60).ok) throw new AppError("Too many attempts. Please wait a few minutes.", "rate_limited");
    if (paymentProvider() === "none") throw new AppError("Online payments aren't available right now. Please call us to pay.", "integration");
    const db = await getDb();
    const tok = await resolveToken(db, input.token, "invoice");
    if (!tok?.entityId) throw new AppError("This payment link has expired. Contact us for a fresh link.", "not_found");
    const [inv] = await db.select().from(invoices).where(and(eq(invoices.id, tok.entityId), eq(invoices.orgId, tok.orgId))).limit(1);
    if (!inv) throw new AppError("Invoice not found.", "not_found");
    const balance = balanceOf(inv);
    let amount = balance;
    if (inv.kind !== "deposit" && input.amount !== undefined && input.amount > 0) {
      if (input.amount < 100) throw badRequest("The minimum online payment is $1.00.", { amount: "At least $1.00" });
      if (input.amount > balance) throw badRequest(`The balance is ${formatCents(balance)}.`, { amount: `No more than ${formatCents(balance)}` });
      amount = input.amount;
    }
    const checkout = await startCheckout(db, tok.orgId, inv.id, { returnToken: input.token, amountCents: amount });
    redirect(checkoutUrl(checkout, input.token));
  });
}

/** Deposit receipts link to the booking; the booking token is issued only when asked for. */
export async function openBookingFromInvoice(form: FormData) {
  const token = String(form.get("token") ?? "");
  const db = await getDb();
  const tok = await resolveToken(db, token, "invoice");
  if (!tok?.entityId) redirect(`/i/${encodeURIComponent(token)}`);
  const [inv] = await db.select().from(invoices).where(and(eq(invoices.id, tok.entityId), eq(invoices.orgId, tok.orgId))).limit(1);
  const [appt] = inv?.jobId
    ? await db.select().from(appointments).where(and(eq(appointments.jobId, inv.jobId), inArray(appointments.status, ["pending_deposit", "confirmed", "checked_in", "in_progress", "completed"]))).orderBy(desc(appointments.createdAt)).limit(1)
    : [];
  if (!inv || !appt) redirect(`/i/${encodeURIComponent(token)}`);
  const booking = await issueToken(db, { orgId: tok.orgId, scope: "booking", entityId: appt.id, customerId: inv.customerId });
  redirect(`/b/${booking}`);
}
