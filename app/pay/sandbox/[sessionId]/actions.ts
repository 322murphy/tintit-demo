"use server";

import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { checkoutSessions } from "@/lib/db/schema";
import { resolveToken } from "@/lib/auth/tokens";
import { randomToken } from "@/lib/auth/crypto";
import { clientIp } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { runAction, type ActionState } from "@/lib/action";
import { AppError } from "@/lib/errors";
import { paymentProvider, signSandboxEvent, verifySandboxEvent } from "@/lib/integrations/payments";
import { processCheckoutCompleted } from "@/lib/services/payment-events";
import { kickJobs } from "@/lib/jobs-runner";

/**
 * Demo-only: emits a signed "checkout.session.completed" event and feeds it
 * through the same verified, idempotent handler as the Stripe webhook.
 */
export async function completeSandboxPayment(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ sessionId: z.string().min(8).max(80), returnToken: z.string().max(128).optional() }), form, async (input) => {
    if (paymentProvider() !== "sandbox") throw new AppError("The payment sandbox is disabled.", "forbidden");
    if (!rateLimit(`sandbox:${await clientIp()}`, 20, 600).ok) throw new AppError("Too many attempts.", "rate_limited");
    const db = await getDb();
    const [session] = await db.select().from(checkoutSessions).where(and(eq(checkoutSessions.provider, "sandbox"), eq(checkoutSessions.providerSessionId, input.sessionId))).limit(1);
    if (!session) throw new AppError("Checkout session not found.", "not_found");
    if (session.status !== "open") throw new AppError("This checkout session is already complete.", "conflict");

    const payload = { id: `evt_sbx_${randomToken(10)}`, type: "checkout.session.completed", sessionId: session.providerSessionId, amountCents: session.amountCents };
    const body = JSON.stringify(payload);
    const signature = signSandboxEvent(body);
    if (!verifySandboxEvent(body, signature)) throw new AppError("Sandbox signature check failed.", "integration");
    await processCheckoutCompleted(db, { provider: "sandbox", eventId: payload.id, sessionId: session.providerSessionId, paymentRef: `pi_sbx_${randomToken(10)}`, amountCents: session.amountCents, raw: payload });
    kickJobs();

    const tok = input.returnToken ? await resolveToken(db, input.returnToken, "invoice") : null;
    if (tok?.entityId === session.invoiceId) redirect(`/i/${encodeURIComponent(input.returnToken!)}?checkout=success`);
    redirect(`/pay/sandbox/${encodeURIComponent(session.providerSessionId)}`);
  });
}
