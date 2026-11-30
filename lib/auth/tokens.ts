import { and, eq, gt, isNull } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import { accessTokens } from "@/lib/db/schema";
import { randomToken, sha256 } from "./crypto";

/**
 * Scoped, expiring guest links (estimate view, invoice pay, booking manage,
 * warranty certificate, portal magic link, password reset). Only the SHA-256
 * hash is stored; the raw token lives in the URL.
 */

type Scope = (typeof accessTokens.$inferInsert)["scope"];

const DEFAULT_TTL_HOURS: Record<Scope, number> = {
  estimate: 24 * 45,
  invoice: 24 * 60,
  booking: 24 * 90,
  warranty: 24 * 365 * 10,
  portal_login: 0.5,
  password_reset: 1,
  review: 24 * 30,
  unsubscribe: 24 * 365 * 5,
};

export async function issueToken(
  db: DbOrTx,
  input: { orgId: string; scope: Scope; entityId?: string | null; customerId?: string | null; userId?: string | null; ttlHours?: number; singleUse?: boolean },
) {
  const raw = randomToken(24);
  const ttl = input.ttlHours ?? DEFAULT_TTL_HOURS[input.scope];
  await db.insert(accessTokens).values({
    orgId: input.orgId,
    tokenHash: sha256(raw),
    scope: input.scope,
    entityId: input.entityId ?? null,
    customerId: input.customerId ?? null,
    userId: input.userId ?? null,
    expiresAt: new Date(Date.now() + ttl * 3600_000),
    singleUse: input.singleUse ?? (input.scope === "portal_login" || input.scope === "password_reset"),
  });
  return raw;
}

export async function resolveToken(db: DbOrTx, raw: string | undefined | null, scope: Scope, opts: { consume?: boolean } = {}) {
  if (!raw || raw.length < 16 || raw.length > 128) return null;
  const [row] = await db
    .select()
    .from(accessTokens)
    .where(and(eq(accessTokens.tokenHash, sha256(raw)), eq(accessTokens.scope, scope), gt(accessTokens.expiresAt, new Date()), isNull(accessTokens.revokedAt)))
    .limit(1);
  if (!row) return null;
  if (row.singleUse && row.usedAt) return null;
  if (opts.consume || row.singleUse) {
    await db.update(accessTokens).set({ usedAt: new Date() }).where(eq(accessTokens.id, row.id));
  }
  return row;
}

export async function revokeTokensFor(db: DbOrTx, entityId: string, scope: Scope) {
  await db.update(accessTokens).set({ revokedAt: new Date() }).where(and(eq(accessTokens.entityId, entityId), eq(accessTokens.scope, scope)));
}
