import { NextResponse } from "next/server";
import { loginWithPassword, isStaff, destroySession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";

export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for") ?? "local";
  if (!rateLimit(`login:${ip}`, 10, 60_000).ok) {
    return NextResponse.redirect(new URL("/login?error=Too%20many%20attempts", req.url), 303);
  }
  const form = await req.formData();
  const email = String(form.get("email") ?? "");
  const password = String(form.get("password") ?? "");
  const result = await loginWithPassword(email, password);
  if (!result.ok) {
    return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(result.error)}`, req.url), 303);
  }
  if (!isStaff(result.profile.role)) {
    await destroySession();
    return NextResponse.redirect(new URL("/login?error=staff-only", req.url), 303);
  }
  const dest = result.profile.role === "installer" ? "/installer" : "/app";
  return NextResponse.redirect(new URL(dest, req.url), 303);
}
