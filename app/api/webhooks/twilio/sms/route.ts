import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { customers } from "@/lib/db/schema";
import { verifyTwilioSignature, STOP_WORDS, START_WORDS } from "@/lib/integrations/sms";
import { recordInbound, setConsent } from "@/lib/services/messaging";
import { getPublicOrg, notify } from "@/lib/services/core";
import { recordWebhookEvent } from "@/lib/services/billing";
import { normalizePhone } from "@/lib/utils";

const twiml = (msg?: string) =>
  new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${msg ? `<Message>${msg.replace(/[<&>]/g, "")}</Message>` : ""}</Response>`, { headers: { "Content-Type": "text/xml" } });

/** Inbound SMS. Verifies X-Twilio-Signature, threads into the inbox and honors STOP/START. */
export async function POST(req: Request) {
  const form = await req.formData();
  const params = Object.fromEntries(Array.from(form.entries()).map(([k, v]) => [k, String(v)]));
  const url = `${(process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")}/api/webhooks/twilio/sms`;
  if (!verifyTwilioSignature(url, params, req.headers.get("x-twilio-signature"))) return new Response("Invalid signature", { status: 403 });

  const db = await getDb();
  const rec = await recordWebhookEvent(db, "twilio", params.MessageSid ?? `sms-${Date.now()}`, "sms.inbound", { from: params.From, sid: params.MessageSid });
  if (!rec.fresh) return twiml();

  const org = await getPublicOrg(db);
  const from = normalizePhone(params.From) ?? params.From;
  const body = (params.Body ?? "").trim();
  const [customer] = await db
    .select()
    .from(customers)
    .where(and(eq(customers.orgId, org.id), eq(customers.phoneNormalized, from), isNull(customers.deletedAt), isNull(customers.mergedIntoId)))
    .limit(1);

  const word = body.toLowerCase();
  if (customer && STOP_WORDS.includes(word)) {
    await setConsent(db, { orgId: org.id, customerId: customer.id, channel: "sms", purpose: "transactional", granted: false, source: "sms:STOP" });
  } else if (customer && START_WORDS.includes(word)) {
    await setConsent(db, { orgId: org.id, customerId: customer.id, channel: "sms", purpose: "transactional", granted: true, source: "sms:START" });
  }
  await recordInbound(db, { orgId: org.id, customerId: customer?.id ?? null, channel: "sms", from, body: body.slice(0, 2000), providerRef: params.MessageSid ?? null });
  await notify(db, { orgId: org.id, title: `New text from ${customer ? [customer.firstName, customer.lastName].filter(Boolean).join(" ") : from}`, body: body.slice(0, 140), link: "/admin/inbox", roleKeys: ["sales", "manager"] });
  // Carrier handles STOP/START confirmations; no auto-reply here.
  return twiml();
}
