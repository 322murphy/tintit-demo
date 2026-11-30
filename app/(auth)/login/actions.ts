"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { clientIp, createSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { getPublicOrg, audit } from "@/lib/services/core";
import type { ActionState } from "@/lib/action";

const schema = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(200), next: z.string().optional() });

// Equal-cost comparison for unknown emails to avoid user enumeration by timing.
const DUMMY_HASH = "$2b$10$CwTycUXWue0Thq9StjUM0uJ8.yYV1u3mM2W2rS0d1Q8k5mYwZ1Z2a";

export async function loginAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const parsed = schema.safeParse({ email: form.get("email"), password: form.get("password"), next: form.get("next") ?? undefined });
  if (!parsed.success) return { ok: false, error: "Enter your email and password.", at: Date.now() };
  const ip = await clientIp();
  const rl = rateLimit(`login:${ip}:${parsed.data.email}`, 8, 15 * 60);
  if (!rl.ok) return { ok: false, error: `Too many attempts. Try again in ${Math.ceil((rl.retryAfterSec ?? 60) / 60)} minutes.`, at: Date.now() };

  const db = await getDb();
  const org = await getPublicOrg(db);
  const [user] = await db.select().from(users).where(and(eq(users.orgId, org.id), eq(users.email, parsed.data.email), eq(users.kind, "staff"))).limit(1);
  const ok = await bcrypt.compare(parsed.data.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok || !user.isActive) {
    if (user) await audit(db, { orgId: org.id, userId: user.id, action: "auth.login_failed", entityType: "user", entityId: user.id, summary: "Failed sign-in", ip });
    return { ok: false, error: "That email and password don’t match an active account.", at: Date.now() };
  }
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await audit(db, { orgId: org.id, userId: user.id, action: "auth.login", entityType: "user", entityId: user.id, summary: "Signed in", ip });
  await createSession({ id: user.id, orgId: user.orgId, kind: "staff", sessionVersion: user.sessionVersion });
  const next = parsed.data.next && parsed.data.next.startsWith("/") && !parsed.data.next.startsWith("//") ? parsed.data.next : user.roleKey === "installer" ? "/installer" : "/admin";
  redirect(next);
}
