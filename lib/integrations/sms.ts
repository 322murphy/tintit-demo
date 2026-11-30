import { createHmac } from "node:crypto";
import { safeEqual } from "@/lib/auth/crypto";
import type { SendResult } from "./email";

/** Twilio adapter (REST, no SDK). */

export function smsConfigured() {
  return Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER);
}

export async function sendSms(input: { to: string; body: string; statusCallback?: string }): Promise<SendResult> {
  if (!smsConfigured()) return { status: "not_configured", provider: "twilio" };
  const sid = process.env.TWILIO_ACCOUNT_SID!;
  const auth = Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64");
  const form = new URLSearchParams({ To: input.to, From: process.env.TWILIO_FROM_NUMBER!, Body: input.body });
  if (input.statusCallback) form.set("StatusCallback", input.statusCallback);
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as { sid?: string; message?: string };
    if (!res.ok) return { status: "failed", provider: "twilio", error: body.message ?? `HTTP ${res.status}` };
    return { status: "sent", provider: "twilio", providerRef: body.sid };
  } catch (err) {
    return { status: "failed", provider: "twilio", error: err instanceof Error ? err.message : String(err) };
  }
}

/** Validates X-Twilio-Signature: base64(HMAC-SHA1(authToken, url + sorted(key+value))). */
export function verifyTwilioSignature(url: string, params: Record<string, string>, signature: string | null) {
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!token || !signature) return false;
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  const expected = createHmac("sha1", token).update(data).digest("base64");
  return safeEqual(expected, signature);
}

export const STOP_WORDS = ["stop", "stopall", "unsubscribe", "cancel", "end", "quit"];
export const START_WORDS = ["start", "unstop", "yes"];
