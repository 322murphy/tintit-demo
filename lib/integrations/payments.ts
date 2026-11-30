import Stripe from "stripe";
import { hmacSha256Hex, randomToken, safeEqual, sessionSecret } from "@/lib/auth/crypto";

/**
 * Payment provider adapter.
 *  - "stripe": hosted Checkout + signed webhooks (production).
 *  - "sandbox": demo-only provider. Enabled only when DEMO_MODE=true and Stripe
 *    keys are absent. It never moves money and is labeled as such in the UI;
 *    its events are HMAC-signed and flow through the same idempotent handler.
 */

export type PaymentProvider = "stripe" | "sandbox" | "none";

export function paymentProvider(): PaymentProvider {
  if (process.env.STRIPE_SECRET_KEY) return "stripe";
  if (process.env.DEMO_MODE === "true" && process.env.NODE_ENV !== "production") return "sandbox";
  if (process.env.DEMO_MODE === "true" && process.env.ALLOW_SANDBOX_IN_PRODUCTION === "true") return "sandbox";
  return "none";
}

let stripeClient: Stripe | null = null;
export function stripe() {
  if (!process.env.STRIPE_SECRET_KEY) throw new Error("Stripe is not configured");
  stripeClient ??= new Stripe(process.env.STRIPE_SECRET_KEY);
  return stripeClient;
}

export type CheckoutRequest = {
  invoiceId: string;
  invoiceNumber: string;
  amountCents: number;
  currency: string;
  customerEmail?: string | null;
  description: string;
  successUrl: string;
  cancelUrl: string;
  metadata: Record<string, string>;
};

export async function createCheckout(req: CheckoutRequest): Promise<{ provider: "stripe" | "sandbox"; sessionId: string; url: string }> {
  const provider = paymentProvider();
  if (provider === "stripe") {
    const session = await stripe().checkout.sessions.create(
      {
        mode: "payment",
        customer_email: req.customerEmail ?? undefined,
        line_items: [{ quantity: 1, price_data: { currency: req.currency.toLowerCase(), unit_amount: req.amountCents, product_data: { name: req.description } } }],
        success_url: req.successUrl,
        cancel_url: req.cancelUrl,
        metadata: req.metadata,
        payment_intent_data: { metadata: req.metadata },
      },
      { idempotencyKey: `checkout:${req.invoiceId}:${req.amountCents}:${Math.floor(Date.now() / 600_000)}` },
    );
    return { provider: "stripe", sessionId: session.id, url: session.url! };
  }
  if (provider === "sandbox") {
    const sessionId = `sbx_${randomToken(12)}`;
    return { provider: "sandbox", sessionId, url: `/pay/sandbox/${sessionId}` };
  }
  throw new Error("Online payments are not configured.");
}

export function verifyStripeWebhook(rawBody: string, signature: string | null) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !signature) throw new Error("Missing Stripe webhook secret or signature");
  return stripe().webhooks.constructEvent(rawBody, signature, secret);
}

export async function refundStripe(paymentIntentId: string, amountCents: number, idempotencyKey: string) {
  return stripe().refunds.create({ payment_intent: paymentIntentId, amount: amountCents }, { idempotencyKey });
}

/** Sandbox events are signed with the session secret so they cannot be forged from the browser. */
export function signSandboxEvent(payload: string) {
  return hmacSha256Hex(`sandbox:${sessionSecret()}`, payload);
}

export function verifySandboxEvent(payload: string, signature: string) {
  return safeEqual(signSandboxEvent(payload), signature);
}
