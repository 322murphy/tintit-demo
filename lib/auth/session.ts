import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { createHash, randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { eq, and, gt, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { magicLinks, profiles, sessions } from "@/lib/db/schema";
import { getEnv } from "@/lib/env";

export type UserRole = "owner" | "manager" | "sales" | "front_desk" | "installer" | "customer";

export type SessionUser = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  customerId: string | null;
  employeeId?: string | null;
};

const COOKIE = "tintit_session";
const STAFF_ROLES: UserRole[] = ["owner", "manager", "sales", "front_desk", "installer"];

function secretKey() {
  const secret = getEnv().SESSION_SECRET ?? "dev-only-insecure-session-secret-change-me";
  return new TextEncoder().encode(secret);
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function hashPassword(password: string) {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash);
}

export async function createSession(profileId: string) {
  const db = await getDb();
  const token = randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 14);
  await db.insert(sessions).values({ profileId, tokenHash, expiresAt });
  const jwt = await new SignJWT({ sub: profileId, sid: tokenHash })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("14d")
    .sign(secretKey());
  const jar = await cookies();
  jar.set(COOKIE, jwt, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
  return token;
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) {
    try {
      const { payload } = await jwtVerify(token, secretKey());
      const sid = String(payload.sid ?? "");
      if (sid) {
        await (await getDb()).delete(sessions).where(eq(sessions.tokenHash, sid));
      }
    } catch {
      // ignore invalid token
    }
  }
  jar.delete(COOKIE);
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey());
    const profileId = String(payload.sub ?? "");
    const sid = String(payload.sid ?? "");
    if (!profileId || !sid) return null;
    const db = await getDb();
    const [row] = await db
      .select()
      .from(sessions)
      .where(and(eq(sessions.tokenHash, sid), gt(sessions.expiresAt, new Date())))
      .limit(1);
    if (!row) return null;
    const [profile] = await db.select().from(profiles).where(eq(profiles.id, profileId)).limit(1);
    if (!profile || !profile.active) return null;
    return {
      id: profile.id,
      email: profile.email,
      firstName: profile.firstName,
      lastName: profile.lastName,
      role: profile.role,
      customerId: profile.customerId,
    };
  } catch {
    return null;
  }
}

export async function loginWithPassword(email: string, password: string) {
  try {
    const db = await getDb();
    const [profile] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.email, email.toLowerCase().trim()))
      .limit(1);
    if (!profile?.passwordHash || !profile.active) {
      return { ok: false as const, error: "Invalid email or password" };
    }
    const valid = await verifyPassword(password, profile.passwordHash);
    if (!valid) return { ok: false as const, error: "Invalid email or password" };
    await db.update(profiles).set({ lastLoginAt: new Date(), updatedAt: new Date() }).where(eq(profiles.id, profile.id));
    await createSession(profile.id);
    return { ok: true as const, profile };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Login failed";
    return { ok: false as const, error: message };
  }
}

export function isStaff(role: UserRole) {
  return STAFF_ROLES.includes(role);
}

export async function createMagicLink(email: string, purpose = "portal") {
  const db = await getDb();
  const token = randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + 1000 * 60 * 30);
  await db.insert(magicLinks).values({
    email: email.toLowerCase().trim(),
    tokenHash,
    purpose,
    expiresAt,
  });
  return token;
}

export async function consumeMagicLink(token: string) {
  const db = await getDb();
  const tokenHash = hashToken(token);
  const [link] = await db
    .select()
    .from(magicLinks)
    .where(and(eq(magicLinks.tokenHash, tokenHash), isNull(magicLinks.consumedAt), gt(magicLinks.expiresAt, new Date())))
    .limit(1);
  if (!link) return null;
  await db.update(magicLinks).set({ consumedAt: new Date() }).where(eq(magicLinks.id, link.id));
  return link;
}

export { COOKIE as SESSION_COOKIE };
