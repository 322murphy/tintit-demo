import { NextResponse } from "next/server";
import twilio from "twilio";
import { getEnv, integrationStatus } from "@/lib/env";
import { findOrCreateCustomer } from "@/lib/customers/upsert";
import { getDb } from "@/lib/db";
import { leads, pipelineStages } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { emitDomainEvent } from "@/lib/events/emit";
import { sendSms } from "@/lib/integrations/messaging";

export async function POST(req: Request) {
  const env = getEnv();
  const status = integrationStatus();
  const raw = await req.text();
  const params = Object.fromEntries(new URLSearchParams(raw));

  if (status.twilio) {
    const signature = req.headers.get("x-twilio-signature") ?? "";
    const url = `${env.NEXT_PUBLIC_APP_URL}/api/webhooks/twilio/voice`;
    const valid = twilio.validateRequest(env.TWILIO_AUTH_TOKEN!, signature, url, params);
    if (!valid) return NextResponse.json({ error: "Invalid Twilio signature" }, { status: 401 });
  }

  const from = params.From || params.Caller || "";
  const callStatus = params.CallStatus || params.DialCallStatus || "";
  if (!from) return NextResponse.json({ ok: true });
  if (!["no-answer", "busy", "failed", "canceled"].includes(callStatus) && params.CallStatus !== "no-answer") {
    return NextResponse.json({ ok: true, ignored: callStatus });
  }

  const customer = await findOrCreateCustomer({
    firstName: "Unknown",
    phone: from,
    source: "phone",
  });
  const db = await getDb();
  const [stage] = await db.select().from(pipelineStages).where(eq(pipelineStages.slug, "new_lead")).limit(1);
  const [lead] = await db
    .insert(leads)
    .values({
      customerId: customer.id,
      firstName: customer.firstName,
      lastName: customer.lastName,
      phone: customer.phone,
      source: "phone",
      requestedService: "missed call",
      pipelineStageId: stage?.id,
      status: "new",
    })
    .returning();

  await emitDomainEvent("lead.created", {
    leadId: lead.id,
    customerId: customer.id,
    phone: customer.phone,
    firstName: customer.firstName,
    source: "phone",
  });

  await sendSms(
    from,
    "Sorry we missed your call. This is TINT it. Are you looking for a tint quote or trying to schedule an appointment?",
  );

  return NextResponse.json({ ok: true, leadId: lead.id });
}
