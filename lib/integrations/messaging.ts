import { getEnv, integrationStatus } from "@/lib/env";
import { interpolate, type AutomationContext } from "@/lib/automations/types";

export type SendResult = {
  ok: boolean;
  status: "sent" | "not_configured" | "failed";
  providerId?: string;
  error?: string;
};

export async function sendSms(to: string, body: string, ctx?: AutomationContext): Promise<SendResult> {
  const env = getEnv();
  const status = integrationStatus();
  const text = ctx ? interpolate(body, ctx) : body;
  if (!status.twilio) {
    return { ok: false, status: "not_configured", error: "Twilio credentials are not configured" };
  }
  try {
    const twilio = await import("twilio");
    const client = twilio.default(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN);
    const msg = await client.messages.create({
      to,
      from: env.TWILIO_PHONE_NUMBER,
      body: text,
    });
    return { ok: true, status: "sent", providerId: msg.sid };
  } catch (error) {
    return { ok: false, status: "failed", error: error instanceof Error ? error.message : "SMS failed" };
  }
}

export async function sendEmail(input: {
  to: string;
  subject: string;
  html: string;
  text?: string;
  ctx?: AutomationContext;
}): Promise<SendResult> {
  const env = getEnv();
  const status = integrationStatus();
  const subject = input.ctx ? interpolate(input.subject, input.ctx) : input.subject;
  const html = input.ctx ? interpolate(input.html, input.ctx) : input.html;
  if (!status.resend) {
    return { ok: false, status: "not_configured", error: "Resend credentials are not configured" };
  }
  try {
    const { Resend } = await import("resend");
    const resend = new Resend(env.RESEND_API_KEY);
    const result = await resend.emails.send({
      from: env.EMAIL_FROM!,
      to: input.to,
      subject,
      html,
      text: input.text,
    });
    if (result.error) {
      return { ok: false, status: "failed", error: result.error.message };
    }
    return { ok: true, status: "sent", providerId: result.data?.id };
  } catch (error) {
    return {
      ok: false,
      status: "failed",
      error: error instanceof Error ? error.message : "Email failed",
    };
  }
}
