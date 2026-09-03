import Stripe from "stripe";
import { getEnv, integrationStatus } from "@/lib/env";

export function getStripe() {
  const env = getEnv();
  if (!integrationStatus().stripe || !env.STRIPE_SECRET_KEY) return null;
  return new Stripe(env.STRIPE_SECRET_KEY);
}

export async function createCheckoutSession(input: {
  amountCents: number;
  currency?: string;
  customerEmail?: string | null;
  description: string;
  successUrl: string;
  cancelUrl: string;
  metadata: Record<string, string>;
}) {
  const stripe = getStripe();
  if (!stripe) {
    return { ok: false as const, status: "not_configured" as const, error: "Stripe is not configured" };
  }
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    customer_email: input.customerEmail ?? undefined,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: (input.currency ?? "usd").toLowerCase(),
          unit_amount: input.amountCents,
          product_data: { name: input.description },
        },
      },
    ],
    metadata: input.metadata,
  });
  return { ok: true as const, url: session.url, id: session.id };
}

export function verifyStripeWebhook(body: string, signature: string) {
  const env = getEnv();
  const stripe = getStripe();
  if (!stripe || !env.STRIPE_WEBHOOK_SECRET) return null;
  return stripe.webhooks.constructEvent(body, signature, env.STRIPE_WEBHOOK_SECRET);
}
