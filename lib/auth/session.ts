import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { locationMemberships, roles, users } from "@/lib/db/schema";
import { sessionSecret } from "./crypto";
import { hasPermission, type Permission } from "./permissions";
import { AppError } from "@/lib/errors";

export const SESSION_COOKIE = "tintit_session";

export type Ctx = {
  orgId: string;
  userId: string;
  kind: "staff" | "customer" | "partner";
  name: string;
  email: string;
  roleKey: string;
  roleName: string;
  permissions: string[];
  /** null = all locations */
  locationIds: string[] | null;
  customerId: string | null;
  fleetAccountId: string | null;
};

const key = () => new TextEncoder().encode(sessionSecret());

export async function createSession(user: { id: string; orgId: string; kind: Ctx["kind"]; sessionVersion: number }) {
  const maxAge = user.kind === "staff" ? 60 * 60 * 12 : 60 * 60 * 24 * 14;
  const token = await new SignJWT({ org: user.orgId, kind: user.kind, v: user.sessionVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${maxAge}s`)
    .sign(key());
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  });
}

export async function destroySession() {
  (await cookies()).delete(SESSION_COOKIE);
}

export const getCtx = cache(async (): Promise<Ctx | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  let payload: { sub?: string; org?: string; v?: number };
  try {
    ({ payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] }));
  } catch {
    return null;
  }
  if (!payload.sub || !payload.org) return null;
  const db = await getDb();
  const [row] = await db
    .select({ user: users, role: roles })
    .from(users)
    .leftJoin(roles, and(eq(roles.orgId, users.orgId), eq(roles.key, users.roleKey)))
    .where(and(eq(users.id, payload.sub), eq(users.orgId, payload.org)))
    .limit(1);
  if (!row || !row.user.isActive || row.user.sessionVersion !== payload.v) return null;
  let locationIds: string[] | null = null;
  if (row.user.kind === "staff" && !row.role?.allLocations) {
    const m = await db.select({ id: locationMemberships.locationId }).from(locationMemberships).where(eq(locationMemberships.userId, row.user.id));
    locationIds = m.map((x) => x.id);
  }
  return {
    orgId: row.user.orgId,
    userId: row.user.id,
    kind: row.user.kind,
    name: row.user.name,
    email: row.user.email,
    roleKey: row.user.roleKey,
    roleName: row.role?.name ?? row.user.roleKey,
    permissions: row.user.kind === "staff" ? (row.role?.permissions ?? []) : [],
    locationIds,
    customerId: row.user.customerId,
    fleetAccountId: row.user.fleetAccountId,
  };
});

export function can(ctx: Ctx, perm: Permission | Permission[]) {
  return hasPermission(ctx.permissions, perm);
}

export function assertCan(ctx: Ctx, perm: Permission | Permission[]) {
  if (!can(ctx, perm)) throw new AppError("You do not have permission to do that.", "forbidden");
}

export function canAccessLocation(ctx: Ctx, locationId: string | null | undefined) {
  if (!locationId || ctx.locationIds === null) return true;
  return ctx.locationIds.includes(locationId);
}

/** Page guard: redirects to login, or to the dashboard with a notice when the role lacks access. */
export async function requireStaff(perm?: Permission | Permission[]): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx || ctx.kind !== "staff") {
    const h = await headers();
    const path = h.get("x-pathname") ?? "/admin";
    redirect(`/login?next=${encodeURIComponent(path)}`);
  }
  if (perm && !can(ctx, perm)) redirect("/admin/forbidden");
  return ctx;
}

/** Action guard: throws instead of redirecting so the form can show the error. */
export async function staffAction(perm?: Permission | Permission[]): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx || ctx.kind !== "staff") throw new AppError("Your session has expired. Please sign in again.", "unauthorized");
  if (perm) assertCan(ctx, perm);
  return ctx;
}

export async function requireCustomer(): Promise<Ctx & { customerId: string }> {
  const ctx = await getCtx();
  if (!ctx || ctx.kind !== "customer" || !ctx.customerId) redirect("/portal/login");
  return ctx as Ctx & { customerId: string };
}

export async function requirePartner(): Promise<Ctx & { fleetAccountId: string }> {
  const ctx = await getCtx();
  if (!ctx || ctx.kind !== "partner" || !ctx.fleetAccountId) redirect("/partner/login");
  return ctx as Ctx & { fleetAccountId: string };
}

export async function clientIp() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}
