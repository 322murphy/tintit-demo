import { and, asc, eq, sql } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import { auditLogs, activities, numberSequences, notifications, organizations, locations, users } from "@/lib/db/schema";

/** Document numbering: atomic increment per (org, key). Row lock prevents duplicates. */
export const NUMBER_PREFIXES: Record<string, string> = {
  estimate: "EST-",
  invoice: "INV-",
  job: "JOB-",
  purchase_order: "PO-",
  warranty: "WTY-",
  claim: "CLM-",
  credit_note: "CN-",
};

export async function nextNumber(db: DbOrTx, orgId: string, key: keyof typeof NUMBER_PREFIXES | string) {
  const prefix = NUMBER_PREFIXES[key] ?? `${key.toUpperCase()}-`;
  const [row] = await db
    .insert(numberSequences)
    .values({ orgId, key, prefix, nextValue: 1002 })
    .onConflictDoUpdate({ target: [numberSequences.orgId, numberSequences.key], set: { nextValue: sql`${numberSequences.nextValue} + 1` } })
    .returning();
  return `${row.prefix}${row.nextValue - 1}`;
}

export async function audit(
  db: DbOrTx,
  input: { orgId: string; userId?: string | null; action: string; entityType: string; entityId?: string | null; summary: string; before?: unknown; after?: unknown; reason?: string | null; ip?: string | null },
) {
  await db.insert(auditLogs).values({
    orgId: input.orgId,
    userId: input.userId ?? null,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    summary: input.summary,
    before: (input.before ?? null) as never,
    after: (input.after ?? null) as never,
    reason: input.reason ?? null,
    ip: input.ip ?? null,
  });
}

export async function logActivity(
  db: DbOrTx,
  input: { orgId: string; type: string; summary: string; body?: string | null; customerId?: string | null; leadId?: string | null; estimateId?: string | null; jobId?: string | null; userId?: string | null; meta?: Record<string, unknown> },
) {
  await db.insert(activities).values({
    orgId: input.orgId,
    type: input.type,
    summary: input.summary,
    body: input.body ?? null,
    customerId: input.customerId ?? null,
    leadId: input.leadId ?? null,
    estimateId: input.estimateId ?? null,
    jobId: input.jobId ?? null,
    userId: input.userId ?? null,
    meta: input.meta ?? {},
  });
}

export async function notify(
  db: DbOrTx,
  input: { orgId: string; title: string; body?: string; link?: string; level?: "info" | "success" | "warning" | "critical"; userId?: string | null; roleKeys?: string[]; locationId?: string | null },
) {
  if (input.userId) {
    await db.insert(notifications).values({ orgId: input.orgId, userId: input.userId, title: input.title, body: input.body, link: input.link, level: input.level ?? "info", locationId: input.locationId ?? null });
    return;
  }
  for (const roleKey of input.roleKeys ?? ["owner"]) {
    await db.insert(notifications).values({ orgId: input.orgId, roleKey, title: input.title, body: input.body, link: input.link, level: input.level ?? "info", locationId: input.locationId ?? null });
  }
}

/** Single-business deployment: the public site serves the first (or ORG_SLUG) organization. */
export async function getPublicOrg(db: DbOrTx) {
  const slug = process.env.ORG_SLUG;
  const [org] = slug
    ? await db.select().from(organizations).where(eq(organizations.slug, slug)).limit(1)
    : await db.select().from(organizations).orderBy(asc(organizations.createdAt)).limit(1);
  if (!org) throw new Error("No organization configured. Run the seed or onboarding.");
  return org;
}

export async function getLocations(db: DbOrTx, orgId: string, opts: { activeOnly?: boolean; ids?: string[] | null } = {}) {
  const rows = await db.select().from(locations).where(and(eq(locations.orgId, orgId), opts.activeOnly ? eq(locations.isActive, true) : undefined)).orderBy(asc(locations.name));
  return opts.ids ? rows.filter((r) => opts.ids!.includes(r.id)) : rows;
}

/** Business display time zone (Settings → Regional). Location-specific screens should prefer location.timezone. */
export async function orgTimezone(db: DbOrTx, orgId: string) {
  const { getSetting } = await import("@/lib/settings");
  return (await getSetting(db, orgId, "regional")).timezone;
}

export async function staffByRole(db: DbOrTx, orgId: string, roleKeys: string[]) {
  const rows = await db.select().from(users).where(and(eq(users.orgId, orgId), eq(users.kind, "staff"), eq(users.isActive, true)));
  return rows.filter((u) => roleKeys.includes(u.roleKey));
}
