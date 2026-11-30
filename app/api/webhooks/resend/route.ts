import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { messages } from "@/lib/db/schema";
import { safeEqual } from "@/lib/auth/crypto";
import { recordWebhookEvent } from "@/lib/services/billing";

/** Resend (Svix-signed) delivery events → message delivery status. */
function verifySvix(raw: string, headers: Headers) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  const id = headers.get("svix-id");
  const ts = headers.get("svix-timestamp");
  const sigs = headers.get("svix-signature");
  if (!secret || !id || !ts || !sigs) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${ts}.${raw}`).digest("base64");
  return sigs.split(" ").some((s) => safeEqual(s.split(",")[1] ?? "", expected));
}

export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifySvix(raw, req.headers)) return new Response("Invalid signature", { status: 400 });
  const evt = JSON.parse(raw) as { type: string; data?: { email_id?: string } };
  const db = await getDb();
  const rec = await recordWebhookEvent(db, "resend", req.headers.get("svix-id")!, evt.type, evt as unknown as Record<string, unknown>);
  if (!rec.fresh || !evt.data?.email_id) return new Response(null, { status: 204 });
  const status = evt.type === "email.delivered" ? "delivered" : evt.type === "email.bounced" || evt.type === "email.complained" ? "failed" : null;
  if (status) await db.update(messages).set({ status, error: status === "failed" ? evt.type : null }).where(eq(messages.providerRef, evt.data.email_id));
  return new Response(null, { status: 204 });
}
