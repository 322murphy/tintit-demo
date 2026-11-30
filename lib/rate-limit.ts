/**
 * Fixed-window in-memory rate limiter. Adequate for a single instance; for
 * multi-instance deployments swap the store for Redis/Upstash (see docs/SECURITY.md).
 */
type Bucket = { count: number; resetAt: number };
const store = (globalThis as unknown as { __tintitRate?: Map<string, Bucket> }).__tintitRate ?? new Map<string, Bucket>();
(globalThis as unknown as { __tintitRate?: Map<string, Bucket> }).__tintitRate = store;

export function rateLimit(key: string, limit: number, windowSec: number) {
  const now = Date.now();
  const b = store.get(key);
  if (!b || b.resetAt < now) {
    store.set(key, { count: 1, resetAt: now + windowSec * 1000 });
    return { ok: true, remaining: limit - 1 };
  }
  b.count += 1;
  if (store.size > 10_000) for (const [k, v] of store) if (v.resetAt < now) store.delete(k);
  return { ok: b.count <= limit, remaining: Math.max(0, limit - b.count), retryAfterSec: Math.ceil((b.resetAt - now) / 1000) };
}
