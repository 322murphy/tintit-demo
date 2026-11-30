import { and, desc, eq, sql } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import { conversations, customers, messages, messageTemplates, consentRecords } from "@/lib/db/schema";
import { brandedEmailHtml, sendEmail } from "@/lib/integrations/email";
import { sendSms } from "@/lib/integrations/sms";
import { getSetting } from "@/lib/settings";
import { customerName } from "@/lib/utils";

export type Channel = "email" | "sms";
export type Category = "transactional" | "marketing" | "conversational";

export function renderTemplate(body: string, vars: Record<string, string | number | null | undefined>) {
  return body.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_, k: string) => {
    const v = vars[k];
    return v === null || v === undefined ? "" : String(v);
  });
}

export async function getTemplate(db: DbOrTx, orgId: string, key: string, channel: Channel) {
  const [t] = await db
    .select()
    .from(messageTemplates)
    .where(and(eq(messageTemplates.orgId, orgId), eq(messageTemplates.key, key), eq(messageTemplates.channel, channel), eq(messageTemplates.isActive, true)))
    .limit(1);
  return t ?? null;
}

export async function ensureConversation(db: DbOrTx, input: { orgId: string; customerId?: string | null; leadId?: string | null; jobId?: string | null; locationId?: string | null; subject?: string | null }) {
  if (input.customerId) {
    const [existing] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.orgId, input.orgId), eq(conversations.customerId, input.customerId)))
      .orderBy(desc(conversations.lastMessageAt))
      .limit(1);
    if (existing) return existing;
  }
  const [created] = await db
    .insert(conversations)
    .values({ orgId: input.orgId, customerId: input.customerId ?? null, leadId: input.leadId ?? null, jobId: input.jobId ?? null, locationId: input.locationId ?? null, subject: input.subject ?? null })
    .returning();
  return created;
}

/** Determines whether a message may be sent given consent state. */
export function consentAllows(c: { smsOptedOut: boolean; emailOptedOut: boolean; marketingEmailOptIn: boolean; marketingSmsOptIn: boolean }, channel: Channel, category: Category) {
  if (channel === "sms" && c.smsOptedOut) return { ok: false, reason: "Customer replied STOP to SMS." };
  if (category === "marketing") {
    if (channel === "email" && (!c.marketingEmailOptIn || c.emailOptedOut)) return { ok: false, reason: "No marketing email consent." };
    if (channel === "sms" && !c.marketingSmsOptIn) return { ok: false, reason: "No marketing SMS consent." };
  }
  return { ok: true as const, reason: null };
}

export type SendInput = {
  orgId: string;
  customerId: string;
  channel: Channel;
  category: Category;
  body: string;
  subject?: string | null;
  templateKey?: string | null;
  userId?: string | null;
  /** false = automation not activated for live sending: record as test_mode, do not deliver. */
  live?: boolean;
  conversationId?: string | null;
  leadId?: string | null;
  jobId?: string | null;
};

export async function sendToCustomer(db: DbOrTx, input: SendInput) {
  const [c] = await db.select().from(customers).where(and(eq(customers.id, input.customerId), eq(customers.orgId, input.orgId))).limit(1);
  if (!c) throw new Error("Customer not found");
  const to = input.channel === "email" ? c.email : c.phoneNormalized ?? c.phone;
  const conv = input.conversationId
    ? { id: input.conversationId }
    : await ensureConversation(db, { orgId: input.orgId, customerId: c.id, leadId: input.leadId, jobId: input.jobId, locationId: c.locationId });

  const consent = consentAllows(c, input.channel, input.category);
  const company = await getSetting(db, input.orgId, "company");
  let status: (typeof messages.$inferInsert)["status"];
  let error: string | null = null;
  let provider: string | null = null;
  let providerRef: string | null = null;

  if (!to) {
    status = "failed";
    error = `No ${input.channel === "email" ? "email address" : "phone number"} on file.`;
  } else if (!consent.ok) {
    status = "blocked_consent";
    error = consent.reason;
  } else if (input.live === false) {
    status = "test_mode";
    error = "Automation is in test mode — activate it to send live messages.";
  } else if (input.channel === "email") {
    const footer = input.category === "marketing" ? `${company.name} · Reply STOP or use the unsubscribe link to opt out.` : `${company.name}${company.phone ? ` · ${company.phone}` : ""}`;
    const r = await sendEmail({ to, subject: input.subject ?? company.name, text: input.body, html: brandedEmailHtml({ companyName: company.name, body: input.body, footer }) });
    status = r.status;
    error = r.error ?? (r.status === "not_configured" ? "Email provider not configured — message logged, not delivered." : null);
    provider = r.provider;
    providerRef = r.providerRef ?? null;
  } else {
    const r = await sendSms({ to, body: input.category === "marketing" ? `${input.body}\nReply STOP to opt out.` : input.body });
    status = r.status;
    error = r.error ?? (r.status === "not_configured" ? "SMS provider not configured — message logged, not delivered." : null);
    provider = r.provider;
    providerRef = r.providerRef ?? null;
  }

  const [msg] = await db
    .insert(messages)
    .values({
      orgId: input.orgId,
      conversationId: conv.id,
      direction: "outbound",
      channel: input.channel,
      category: input.category,
      fromAddress: input.channel === "email" ? process.env.EMAIL_FROM ?? company.email : process.env.TWILIO_FROM_NUMBER ?? company.smsPhone,
      toAddress: to,
      subject: input.subject ?? null,
      body: input.body,
      status,
      provider,
      providerRef,
      error,
      attempts: 1,
      templateKey: input.templateKey ?? null,
      sentBy: input.userId ?? null,
    })
    .returning();
  await db.update(conversations).set({ lastMessageAt: new Date() }).where(eq(conversations.id, conv.id));
  return msg;
}

export async function sendTemplate(
  db: DbOrTx,
  input: Omit<SendInput, "body" | "subject" | "category"> & { templateKey: string; vars: Record<string, string | number | null | undefined>; category?: Category },
) {
  const t = await getTemplate(db, input.orgId, input.templateKey, input.channel);
  if (!t) return null;
  return sendToCustomer(db, {
    ...input,
    category: input.category ?? t.category,
    subject: t.subject ? renderTemplate(t.subject, input.vars) : null,
    body: renderTemplate(t.body, input.vars),
  });
}

export async function recordInbound(db: DbOrTx, input: { orgId: string; customerId: string | null; channel: "sms" | "email" | "web" | "portal"; from: string; body: string; subject?: string | null; providerRef?: string | null; leadId?: string | null }) {
  const conv = await ensureConversation(db, { orgId: input.orgId, customerId: input.customerId, leadId: input.leadId, subject: input.subject ?? null });
  const [msg] = await db
    .insert(messages)
    .values({ orgId: input.orgId, conversationId: conv.id, direction: "inbound", channel: input.channel, fromAddress: input.from, body: input.body, subject: input.subject ?? null, status: "received", providerRef: input.providerRef ?? null })
    .returning();
  await db
    .update(conversations)
    .set({ lastMessageAt: new Date(), unreadCount: sql`${conversations.unreadCount} + 1`, status: "open" })
    .where(eq(conversations.id, conv.id));
  return { conversation: conv, message: msg };
}

export async function setConsent(db: DbOrTx, input: { orgId: string; customerId: string; channel: Channel; purpose: "transactional" | "marketing"; granted: boolean; source: string; ip?: string | null; note?: string | null }) {
  await db.insert(consentRecords).values(input);
  const patch: Partial<typeof customers.$inferInsert> = {};
  if (input.purpose === "marketing" && input.channel === "email") patch.marketingEmailOptIn = input.granted;
  if (input.purpose === "marketing" && input.channel === "sms") patch.marketingSmsOptIn = input.granted;
  if (input.channel === "sms" && input.purpose === "transactional") patch.smsOptedOut = !input.granted;
  if (input.channel === "email" && input.purpose === "transactional") patch.emailOptedOut = !input.granted;
  if (input.channel === "sms" && !input.granted && input.purpose === "transactional") patch.marketingSmsOptIn = false;
  await db.update(customers).set({ ...patch, updatedAt: new Date() }).where(eq(customers.id, input.customerId));
}

export function displayName(c: Parameters<typeof customerName>[0]) {
  return customerName(c);
}
