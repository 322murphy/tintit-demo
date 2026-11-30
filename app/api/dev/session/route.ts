import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { createSession } from "@/lib/auth/session";

/**
 * Development-only sign-in shortcut for automated checks (curl/Playwright).
 * Disabled unless NODE_ENV=development AND DEMO_MODE=true; 404 otherwise.
 */
export async function GET(req: NextRequest) {
  if (process.env.NODE_ENV !== "development" || process.env.DEMO_MODE !== "true") return new NextResponse("Not found", { status: 404 });
  const email = req.nextUrl.searchParams.get("email") ?? "owner@tintit.example";
  const kind = (req.nextUrl.searchParams.get("kind") ?? "staff") as "staff" | "customer" | "partner";
  const db = await getDb();
  const [u] = await db.select().from(users).where(and(eq(users.email, email), eq(users.kind, kind))).limit(1);
  if (!u) return NextResponse.json({ error: "No such user" }, { status: 404 });
  await createSession({ id: u.id, orgId: u.orgId, kind: u.kind, sessionVersion: u.sessionVersion });
  return NextResponse.json({ ok: true, user: { email: u.email, role: u.roleKey, kind: u.kind } });
}
