import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { resolveToken } from "@/lib/auth/tokens";
import { createSession } from "@/lib/auth/session";
import { audit } from "@/lib/services/core";

/** Consumes a single-use portal sign-in link and starts a customer session. */
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token");
  const fail = () => NextResponse.redirect(new URL("/portal/login?error=expired", req.url));
  const db = await getDb();
  const tok = await resolveToken(db, token, "portal_login", { consume: true });
  if (!tok?.userId) return fail();
  const [user] = await db.select().from(users).where(and(eq(users.id, tok.userId), eq(users.orgId, tok.orgId), eq(users.kind, "customer"))).limit(1);
  if (!user || !user.isActive || !user.customerId) return fail();
  await createSession({ id: user.id, orgId: user.orgId, kind: "customer", sessionVersion: user.sessionVersion });
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await audit(db, { orgId: user.orgId, userId: user.id, action: "auth.portal_login", entityType: "user", entityId: user.id, summary: "Customer signed in with a magic link", ip: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null });
  return NextResponse.redirect(new URL("/portal", req.url));
}
