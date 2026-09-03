import { NextResponse } from "next/server";
import { verifyStripeWebhook } from "@/lib/integrations/stripe";
import { applyStripePayment } from "@/lib/actions/payments";

export async function POST(req: Request) {
  const signature = req.headers.get("stripe-signature");
  const body = await req.text();
  if (!signature) {
    return NextResponse.json({ error: "Missing stripe-signature" }, { status: 400 });
  }
  let event;
  try {
    event = verifyStripeWebhook(body, signature);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid signature" }, { status: 400 });
  }
  if (!event) {
    return NextResponse.json({ error: "Stripe is not configured" }, { status: 503 });
  }
  if (event.type === "checkout.session.completed") {
    const session = event.data.object as { id: string; payment_intent?: string };
    await applyStripePayment(session.id, typeof session.payment_intent === "string" ? session.payment_intent : undefined);
  }
  return NextResponse.json({ received: true });
}
