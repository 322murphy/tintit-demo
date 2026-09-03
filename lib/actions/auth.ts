"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { rateLimit } from "@/lib/rate-limit";
import { destroySession, getSessionUser, isStaff, loginWithPassword } from "@/lib/auth/session";

export async function staffLoginAction(formData: FormData): Promise<void> {
  const ip = (await headers()).get("x-forwarded-for") ?? "local";
  const limited = rateLimit(`login:${ip}`, 10, 60_000);
  if (!limited.ok) redirect("/login?error=Too%20many%20attempts");
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const result = await loginWithPassword(email, password);
  if (!result.ok) {
    redirect(`/login?error=${encodeURIComponent(result.error)}`);
  }
  if (!isStaff(result.profile.role)) {
    await destroySession();
    redirect("/login?error=staff-only");
  }
  if (result.profile.role === "installer") redirect("/installer");
  redirect("/app");
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}

export async function requireStaff() {
  const user = await getSessionUser();
  if (!user || !isStaff(user.role)) redirect("/login");
  return user;
}

export async function requireRole(roles: string[]) {
  const user = await requireStaff();
  if (user.role !== "owner" && !roles.includes(user.role)) {
    redirect("/app");
  }
  return user;
}
