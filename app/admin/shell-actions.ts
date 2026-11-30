"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq, isNull, or, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { notifications, users } from "@/lib/db/schema";
import { destroySession, getCtx } from "@/lib/auth/session";
import { LOCATION_COOKIE } from "@/lib/auth/location";

export async function logout() {
  await destroySession();
  redirect("/login");
}

export async function setTheme(theme: "light" | "dark") {
  (await cookies()).set("tintit_theme", theme, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
}

export async function setLocation(form: FormData) {
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  const id = String(form.get("locationId") ?? "all");
  if (id !== "all" && ctx.locationIds && !ctx.locationIds.includes(id)) return;
  (await cookies()).set(LOCATION_COOKIE, id, { path: "/", maxAge: 60 * 60 * 24 * 180, sameSite: "lax" });
  const back = String(form.get("back") ?? "/admin");
  redirect(back.startsWith("/admin") ? back : "/admin");
}

export async function markAllNotificationsRead() {
  const ctx = await getCtx();
  if (!ctx) return;
  const db = await getDb();
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.orgId, ctx.orgId), isNull(notifications.readAt), or(eq(notifications.userId, ctx.userId), and(isNull(notifications.userId), inArray(notifications.roleKey, [ctx.roleKey])))));
}

export async function signOutEverywhere() {
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  const db = await getDb();
  const [u] = await db.select().from(users).where(eq(users.id, ctx.userId)).limit(1);
  await db.update(users).set({ sessionVersion: (u?.sessionVersion ?? 1) + 1 }).where(eq(users.id, ctx.userId));
  await destroySession();
  redirect("/login");
}
