import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { issueToken } from "@/lib/auth/tokens";
import { getPublicOrg } from "@/lib/services/core";

const SCOPES = ["estimate", "invoice", "booking", "warranty", "portal_login"] as const;
const PATHS: Record<(typeof SCOPES)[number], string> = { estimate: "/e/", invoice: "/i/", booking: "/b/", warranty: "/w/", portal_login: "/portal/auth?token=" };

/**
 * Development-only: issues a guest token for automated checks of /e, /i, /b, /w.
 * Disabled unless NODE_ENV=development AND DEMO_MODE=true; 404 otherwise.
 */
export async function GET(req: NextRequest) {
  if (process.env.NODE_ENV !== "development" || process.env.DEMO_MODE !== "true") return new NextResponse("Not found", { status: 404 });
  const scope = req.nextUrl.searchParams.get("scope") as (typeof SCOPES)[number] | null;
  const entityId = req.nextUrl.searchParams.get("entityId");
  const userId = req.nextUrl.searchParams.get("userId");
  if (!scope || !SCOPES.includes(scope)) return NextResponse.json({ error: `scope must be one of ${SCOPES.join(", ")}` }, { status: 400 });
  const db = await getDb();
  const org = await getPublicOrg(db);
  const token = await issueToken(db, { orgId: org.id, scope, entityId: entityId || null, userId: userId || null, customerId: req.nextUrl.searchParams.get("customerId") || null });
  return NextResponse.json({ token, url: `${PATHS[scope]}${token}` });
}
