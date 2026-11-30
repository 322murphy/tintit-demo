import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { messages } from "@/lib/db/schema";
import { verifyTwilioSignature } from "@/lib/integrations/sms";

/** Twilio delivery status callback → message delivery status. */
export async function POST(req: Request) {
  const form = await req.formData();
  const params = Object.fromEntries(Array.from(form.entries()).map(([k, v]) => [k, String(v)]));
  const url = `${(process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")}/api/webhooks/twilio/status`;
  if (!verifyTwilioSignature(url, params, req.headers.get("x-twilio-signature"))) return new Response("Invalid signature", { status: 403 });
  const sid = params.MessageSid;
  const s = params.MessageStatus;
  if (sid && s) {
    const status = s === "delivered" ? "delivered" : s === "failed" || s === "undelivered" ? "failed" : s === "sent" ? "sent" : null;
    if (status) {
      const db = await getDb();
      await db.update(messages).set({ status, error: params.ErrorCode ? `Twilio error ${params.ErrorCode}` : null }).where(eq(messages.providerRef, sid));
    }
  }
  return new Response(null, { status: 204 });
}
