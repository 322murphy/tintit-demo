import { and, eq } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { checkoutSessions, webhookEvents } from "@/lib/db/schema";
import { applyVerifiedPayment, recordWebhookEvent } from "./billing";

/**
 * Shared, idempotent handler for a verified "checkout completed" event, used
 * by the Stripe webhook and the demo sandbox. Only call this after the event's
 * signature has been verified.
 */
export async function processCheckoutCompleted(
  db: Db,
  evt: { provider: "stripe" | "sandbox"; eventId: string; sessionId: string; paymentRef: string | null; amountCents: number; raw: Record<string, unknown> },
) {
  const rec = await recordWebhookEvent(db, evt.provider, evt.eventId, "checkout.session.completed", evt.raw);
  if (!rec.fresh) return { status: "duplicate" as const };
  try {
    const result = await db.transaction(async (tx) => {
      const [session] = await tx.select().from(checkoutSessions).where(and(eq(checkoutSessions.provider, evt.provider), eq(checkoutSessions.providerSessionId, evt.sessionId))).limit(1);
      if (!session) throw new Error(`Unknown checkout session ${evt.sessionId}`);
      if (evt.amountCents !== session.amountCents) throw new Error(`Amount mismatch for ${evt.sessionId}: expected ${session.amountCents}, got ${evt.amountCents}`);
      const applied = await applyVerifiedPayment(tx, {
        orgId: session.orgId,
        invoiceId: session.invoiceId,
        amountCents: evt.amountCents,
        provider: evt.provider,
        providerRef: evt.paymentRef ?? evt.sessionId,
        idempotencyKey: `${evt.provider}:${evt.sessionId}`,
        method: "card",
        notes: evt.provider === "sandbox" ? "Demo sandbox payment — no money moved" : null,
      });
      await tx.update(checkoutSessions).set({ status: "complete" }).where(eq(checkoutSessions.id, session.id));
      return applied;
    });
    await db.update(webhookEvents).set({ status: "processed", processedAt: new Date() }).where(eq(webhookEvents.id, rec.id));
    return { status: result.duplicate ? ("duplicate" as const) : ("processed" as const) };
  } catch (err) {
    await db.update(webhookEvents).set({ status: "failed", error: err instanceof Error ? err.message : String(err) }).where(eq(webhookEvents.id, rec.id));
    throw err;
  }
}
