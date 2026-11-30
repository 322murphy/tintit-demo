import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { warranties } from "@/lib/db/schema";
import { getCtx, can, canAccessLocation } from "@/lib/auth/session";
import { issueToken } from "@/lib/auth/tokens";
import { audit } from "@/lib/services/core";

/** Issues a fresh customer certificate link and opens it. Staff-only; the link itself is a scoped guest token. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getCtx();
  if (!ctx || ctx.kind !== "staff") return NextResponse.redirect(new URL(`/login?next=/admin/warranties/${id}`, req.url));
  if (!can(ctx, "warranties.view")) return new Response("Forbidden", { status: 403 });
  const db = await getDb();
  const [w] = await db.select().from(warranties).where(and(eq(warranties.id, id), eq(warranties.orgId, ctx.orgId))).limit(1);
  if (!w || !canAccessLocation(ctx, w.locationId)) return new Response("Not found", { status: 404 });
  const token = await issueToken(db, { orgId: ctx.orgId, scope: "warranty", entityId: w.id, customerId: w.customerId, userId: ctx.userId });
  await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "warranty.certificate_link", entityType: "warranty", entityId: w.id, summary: `Certificate link issued for ${w.number}` });
  return NextResponse.redirect(new URL(`/w/${token}`, req.url));
}
