"use server";

import { z } from "zod";
import { getDb } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { clientIp } from "@/lib/auth/session";
import { issueToken } from "@/lib/auth/tokens";
import { rateLimit } from "@/lib/rate-limit";
import type { ActionState } from "@/lib/action";
import { getPublicOrg } from "@/lib/services/core";
import { findPortalCustomer } from "@/lib/services/portal";
import { getTemplate, renderTemplate, sendToCustomer } from "@/lib/services/messaging";
import { getSetting } from "@/lib/settings";
import { customerName } from "@/lib/utils";

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
const GENERIC = "If we have your email on file, a sign-in link is on its way. It expires in 30 minutes.";

/**
 * Magic-link sign-in. Always answers with the same message so the form can't
 * be used to discover who is a customer. In demo mode only, when email isn't
 * configured, the link is also shown on screen (clearly labeled).
 */
export async function requestPortalLink(_prev: ActionState, form: FormData): Promise<ActionState> {
  const parsed = z.object({ email: z.string().trim().toLowerCase().email() }).safeParse({ email: form.get("email") });
  if (!parsed.success) return { ok: false, error: "Enter the email address you used with us.", fieldErrors: { email: "Enter a valid email" }, at: Date.now() };
  const email = parsed.data.email;
  const ip = await clientIp();
  if (!rateLimit(`portal-link:${ip}`, 6, 10 * 60).ok || !rateLimit(`portal-link-email:${email}`, 3, 10 * 60).ok) {
    return { ok: false, error: "Too many requests. Please wait a few minutes and try again.", at: Date.now() };
  }
  const db = await getDb();
  const org = await getPublicOrg(db);
  const found = await findPortalCustomer(db, org.id, email);
  if (!found) return { ok: true, message: GENERIC, at: Date.now() };

  let user = found.user;
  if (!user) {
    [user] = await db
      .insert(users)
      .values({ orgId: org.id, kind: "customer", email, name: customerName(found.customer), roleKey: "customer", customerId: found.customer.id })
      .onConflictDoNothing()
      .returning();
    if (!user) return { ok: true, message: GENERIC, at: Date.now() };
  }
  if (!user.isActive) return { ok: true, message: GENERIC, at: Date.now() };

  const token = await issueToken(db, { orgId: org.id, scope: "portal_login", userId: user.id, customerId: found.customer.id });
  const loginUrl = `${appUrl()}/portal/auth?token=${token}`;
  const company = await getSetting(db, org.id, "company");
  const tpl = await getTemplate(db, org.id, "portal_login", "email");
  const vars = { loginUrl, companyName: company.name, firstName: found.customer.firstName ?? "" };
  const msg = await sendToCustomer(db, {
    orgId: org.id,
    customerId: found.customer.id,
    channel: "email",
    category: "transactional",
    subject: tpl?.subject ? renderTemplate(tpl.subject, vars) : "Your sign-in link",
    body: tpl ? renderTemplate(tpl.body, vars) : `Use this secure link to sign in to your ${company.name} portal. It expires in 30 minutes.\n\n${loginUrl}`,
    templateKey: "portal_login",
  });
  const demoLink = process.env.DEMO_MODE === "true" && msg.status === "not_configured" ? `/portal/auth?token=${token}` : null;
  return { ok: true, message: GENERIC, data: demoLink ? { demoLink } : undefined, at: Date.now() };
}
