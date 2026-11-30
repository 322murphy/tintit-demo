import type Stripe from "stripe";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { chargebacks, payments, refunds, webhookEvents } from "@/lib/db/schema";
import { verifyStripeWebhook } from "@/lib/integrations/payments";
import { processCheckoutCompleted } from "@/lib/services/payment-events";
import { recordWebhookEvent } from "@/lib/services/billing";
import { processDueJobs } from "@/lib/services/automation";

/**
 * Stripe webhook. The signature is verified against the raw body before any
 * processing; events are stored once (provider + event id) for idempotency.
 * Invoices are only marked paid from here (or the signed sandbox), never from
 * a browser redirect.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  let event: Stripe.Event;
  try {
    event = verifyStripeWebhook(raw, req.headers.get("stripe-signature"));
  } catch (err) {
    return new Response(`Signature verification failed: ${err instanceof Error ? err.message : "invalid"}`, { status: 400 });
  }
  const db = await getDb();
  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const s = event.data.object as Stripe.Checkout.Session;
        if (s.payment_status !== "paid") {
          await recordWebhookEvent(db, "stripe", event.id, event.type, { note: "awaiting async payment", session: s.id });
          break;
        }
        await processCheckoutCompleted(db, {
          provider: "stripe",
          eventId: event.id,
          sessionId: s.id,
          paymentRef: typeof s.payment_intent === "string" ? s.payment_intent : (s.payment_intent?.id ?? null),
          amountCents: s.amount_total ?? 0,
          raw: { id: s.id, amount_total: s.amount_total, metadata: s.metadata, payment_intent: s.payment_intent },
        });
        break;
      }
      case "charge.refunded": {
        const ch = event.data.object as Stripe.Charge;
        const rec = await recordWebhookEvent(db, "stripe", event.id, event.type, { charge: ch.id, amount_refunded: ch.amount_refunded });
        if (!rec.fresh) break;
        const pi = typeof ch.payment_intent === "string" ? ch.payment_intent : ch.payment_intent?.id;
        const [pay] = pi ? await db.select().from(payments).where(and(eq(payments.provider, "stripe"), eq(payments.providerRef, pi))).limit(1) : [];
        for (const r of ch.refunds?.data ?? []) {
          const [exists] = await db.select({ id: refunds.id }).from(refunds).where(eq(refunds.providerRef, r.id)).limit(1);
          if (!exists && pay) {
            // Refund issued outside the app (Stripe dashboard): record it so balances reconcile.
            await db.insert(refunds).values({ orgId: pay.orgId, paymentId: pay.id, amountCents: r.amount, reason: "Refunded in Stripe dashboard", status: r.status === "succeeded" ? "succeeded" : "pending", providerRef: r.id });
          } else if (exists) {
            await db.update(refunds).set({ status: r.status === "succeeded" ? "succeeded" : r.status === "failed" ? "failed" : "pending" }).where(eq(refunds.id, exists.id));
          }
        }
        await db.update(webhookEvents).set({ status: "processed", processedAt: new Date() }).where(eq(webhookEvents.id, rec.id));
        break;
      }
      case "charge.dispute.created": {
        const d = event.data.object as Stripe.Dispute;
        const rec = await recordWebhookEvent(db, "stripe", event.id, event.type, { dispute: d.id, amount: d.amount });
        if (!rec.fresh) break;
        const pi = typeof d.payment_intent === "string" ? d.payment_intent : d.payment_intent?.id;
        const [pay] = pi ? await db.select().from(payments).where(and(eq(payments.provider, "stripe"), eq(payments.providerRef, pi))).limit(1) : [];
        if (pay) {
          await db.insert(chargebacks).values({ orgId: pay.orgId, paymentId: pay.id, amountCents: d.amount, reason: d.reason, providerRef: d.id });
          await db.update(payments).set({ status: "disputed" }).where(eq(payments.id, pay.id));
        }
        await db.update(webhookEvents).set({ status: "processed", processedAt: new Date() }).where(eq(webhookEvents.id, rec.id));
        break;
      }
      default:
        await recordWebhookEvent(db, "stripe", event.id, event.type, { ignored: true });
        await db.update(webhookEvents).set({ status: "ignored" }).where(and(eq(webhookEvents.provider, "stripe"), eq(webhookEvents.eventId, event.id)));
    }
    await processDueJobs(db, 10).catch(() => undefined);
    return Response.json({ received: true });
  } catch (err) {
    console.error("[stripe webhook]", err);
    // Non-2xx makes Stripe retry; the event row prevents double processing.
    return new Response("Processing error", { status: 500 });
  }
}
