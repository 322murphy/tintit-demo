"use server";

import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { customers, profiles } from "@/lib/db/schema";
import { consumeMagicLink, createMagicLink, createSession, getSessionUser } from "@/lib/auth/session";
import { sendEmail } from "@/lib/integrations/messaging";
import { getEnv } from "@/lib/env";

export async function requestPortalLink(email: string) {
  const db = await getDb();
  const normalized = email.toLowerCase().trim();
  const [customer] = await db.select().from(customers).where(eq(customers.email, normalized)).limit(1);
  if (!customer) {
    return { ok: true as const }; // do not leak whether the email exists
  }
  const token = await createMagicLink(normalized, "portal");
  const env = getEnv();
  const url = `${env.NEXT_PUBLIC_APP_URL}/portal/auth?token=${token}`;
  await sendEmail({
    to: normalized,
    subject: "Your TINT it portal link",
    html: `<p>Sign in to your customer portal:</p><p><a href="${url}">${url}</a></p><p>This link expires in 30 minutes.</p>`,
    text: `Sign in: ${url}`,
  });
  return { ok: true as const, configured: Boolean(env.RESEND_API_KEY), previewUrl: env.RESEND_API_KEY ? undefined : url };
}

export async function completePortalAuth(token: string) {
  const link = await consumeMagicLink(token);
  if (!link) return { ok: false as const, error: "Invalid or expired link" };
  const db = await getDb();
  const [customer] = await db.select().from(customers).where(eq(customers.email, link.email)).limit(1);
  if (!customer) return { ok: false as const, error: "No customer found" };
  let [profile] = await db.select().from(profiles).where(eq(profiles.email, link.email)).limit(1);
  if (!profile) {
    [profile] = await db
      .insert(profiles)
      .values({
        email: link.email,
        firstName: customer.firstName,
        lastName: customer.lastName,
        role: "customer",
        customerId: customer.id,
        phone: customer.phone,
      })
      .returning();
  }
  await createSession(profile.id);
  return { ok: true as const };
}

export async function requireCustomer() {
  const user = await getSessionUser();
  if (!user || user.role !== "customer" || !user.customerId) return null;
  return user;
}
