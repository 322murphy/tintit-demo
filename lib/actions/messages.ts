"use server";

import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { conversations, messages } from "@/lib/db/schema";
import { requireStaff } from "@/lib/actions/auth";
import { sendEmail, sendSms } from "@/lib/integrations/messaging";
import { logActivity } from "@/lib/activity";

export async function sendCustomerMessage(input: {
  customerId: string;
  channel: "sms" | "email";
  to: string;
  subject?: string;
  body: string;
  internal?: boolean;
}) {
  const user = await requireStaff();
  const db = await getDb();
  let [convo] = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.customerId, input.customerId), eq(conversations.channel, input.channel)))
    .limit(1);
  if (!convo) {
    [convo] = await db
      .insert(conversations)
      .values({ customerId: input.customerId, channel: input.channel, subject: input.subject })
      .returning();
  }

  if (input.internal) {
    await db.insert(messages).values({
      conversationId: convo.id,
      customerId: input.customerId,
      channel: input.channel,
      direction: "internal",
      status: "sent",
      body: input.body,
      internal: true,
      sentById: user.id,
    });
    return { ok: true as const, status: "sent" as const };
  }

  const result =
    input.channel === "sms"
      ? await sendSms(input.to, input.body)
      : await sendEmail({ to: input.to, subject: input.subject ?? "TINT it", html: `<p>${input.body}</p>`, text: input.body });

  await db.insert(messages).values({
    conversationId: convo.id,
    customerId: input.customerId,
    channel: input.channel,
    direction: "outbound",
    status:
      result.status === "sent" ? "sent" : result.status === "not_configured" ? "not_configured" : "failed",
    toAddress: input.to,
    body: input.body,
    internal: false,
    providerId: result.providerId,
    failureReason: result.error,
    sentById: user.id,
  });
  await db.update(conversations).set({ lastMessageAt: new Date(), updatedAt: new Date() }).where(eq(conversations.id, convo.id));
  await logActivity({
    type: input.channel === "sms" ? "sms.sent" : "email.sent",
    summary: `${input.channel} ${result.status}`,
    actorId: user.id,
    customerId: input.customerId,
    metadata: { status: result.status, error: result.error },
  });
  return result;
}
