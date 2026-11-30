import { and, desc, eq, gte, isNull, or, sql, inArray } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import {
  activities,
  appointments,
  consentRecords,
  conversations,
  customers,
  estimates,
  feedback,
  invoices,
  jobs,
  leads,
  payments,
  properties,
  referrals,
  vehicles,
  warranties,
  warrantyClaims,
  users,
  creditNotes,
  reviewInvitations,
  campaignRecipients,
} from "@/lib/db/schema";
import { normalizePhone, randomCode } from "@/lib/utils";
import { audit, logActivity } from "./core";
import { emitEvent } from "./automation";
import { setConsent } from "./messaging";

export type CustomerInput = {
  firstName?: string | null;
  lastName?: string | null;
  companyName?: string | null;
  email?: string | null;
  phone?: string | null;
  type?: (typeof customers.$inferInsert)["type"];
  locationId?: string | null;
  leadSource?: string | null;
  marketingEmailOptIn?: boolean;
  marketingSmsOptIn?: boolean;
  fleetAccountId?: string | null;
  notes?: string | null;
};

/** Finds a likely duplicate by normalized phone or email. */
export async function findDuplicate(db: DbOrTx, orgId: string, input: { email?: string | null; phone?: string | null }, excludeId?: string) {
  const phone = normalizePhone(input.phone);
  const email = input.email?.trim().toLowerCase() || null;
  if (!phone && !email) return null;
  const conds = [phone ? eq(customers.phoneNormalized, phone) : undefined, email ? eq(sql`lower(${customers.email})`, email) : undefined].filter(Boolean);
  const rows = await db
    .select()
    .from(customers)
    .where(and(eq(customers.orgId, orgId), isNull(customers.deletedAt), isNull(customers.mergedIntoId), or(...(conds as never[]))))
    .limit(5);
  return rows.find((r) => r.id !== excludeId) ?? null;
}

export async function findOrCreateCustomer(db: DbOrTx, orgId: string, input: CustomerInput, opts: { source: string; ip?: string | null; userId?: string | null }) {
  const existing = await findDuplicate(db, orgId, input);
  if (existing) {
    const patch: Partial<typeof customers.$inferInsert> = {};
    if (!existing.email && input.email) patch.email = input.email.toLowerCase();
    if (!existing.phone && input.phone) {
      patch.phone = input.phone;
      patch.phoneNormalized = normalizePhone(input.phone);
    }
    if (!existing.firstName && input.firstName) patch.firstName = input.firstName;
    if (!existing.lastName && input.lastName) patch.lastName = input.lastName;
    if (Object.keys(patch).length) await db.update(customers).set({ ...patch, updatedAt: new Date() }).where(eq(customers.id, existing.id));
    if (input.marketingEmailOptIn) await setConsent(db, { orgId, customerId: existing.id, channel: "email", purpose: "marketing", granted: true, source: opts.source, ip: opts.ip });
    if (input.marketingSmsOptIn) await setConsent(db, { orgId, customerId: existing.id, channel: "sms", purpose: "marketing", granted: true, source: opts.source, ip: opts.ip });
    return { customer: { ...existing, ...patch }, created: false };
  }
  const [created] = await db
    .insert(customers)
    .values({
      orgId,
      locationId: input.locationId ?? null,
      type: input.type ?? "individual",
      firstName: input.firstName ?? null,
      lastName: input.lastName ?? null,
      companyName: input.companyName ?? null,
      email: input.email?.toLowerCase() ?? null,
      phone: input.phone ?? null,
      phoneNormalized: normalizePhone(input.phone),
      leadSource: input.leadSource ?? opts.source,
      fleetAccountId: input.fleetAccountId ?? null,
      notes: input.notes ?? null,
      referralCode: randomCode(7),
    })
    .returning();
  if (input.marketingEmailOptIn) await setConsent(db, { orgId, customerId: created.id, channel: "email", purpose: "marketing", granted: true, source: opts.source, ip: opts.ip });
  if (input.marketingSmsOptIn) await setConsent(db, { orgId, customerId: created.id, channel: "sms", purpose: "marketing", granted: true, source: opts.source, ip: opts.ip });
  await logActivity(db, { orgId, type: "customer.created", summary: `Customer created via ${opts.source}`, customerId: created.id, userId: opts.userId });
  return { customer: created, created: true };
}

/**
 * Creates a lead, or refreshes the customer's open lead from the last 30 days
 * instead of creating a duplicate.
 */
export async function captureLead(
  db: DbOrTx,
  orgId: string,
  input: {
    customerId: string;
    title: string;
    serviceCategory: string;
    source: string;
    valueCents?: number;
    locationId?: string | null;
    utm?: Record<string, string>;
    notes?: string | null;
    stageKey?: string;
    estimateId?: string | null;
    referralCode?: string | null;
  },
  opts: { userId?: string | null } = {},
) {
  const since = new Date(Date.now() - 30 * 86400_000);
  const [open] = await db
    .select()
    .from(leads)
    .where(and(eq(leads.orgId, orgId), eq(leads.customerId, input.customerId), eq(leads.status, "open"), gte(leads.createdAt, since)))
    .orderBy(desc(leads.createdAt))
    .limit(1);
  if (open) {
    const [updated] = await db
      .update(leads)
      .set({
        valueCents: Math.max(open.valueCents, input.valueCents ?? 0),
        estimateId: input.estimateId ?? open.estimateId,
        stageKey: input.stageKey && open.stageKey === "new" ? input.stageKey : open.stageKey,
        notes: input.notes ? [open.notes, input.notes].filter(Boolean).join("\n") : open.notes,
        updatedAt: new Date(),
      })
      .where(eq(leads.id, open.id))
      .returning();
    await logActivity(db, { orgId, type: "lead.updated", summary: `Returning inquiry via ${input.source}: ${input.title}`, customerId: input.customerId, leadId: open.id, userId: opts.userId });
    return { lead: updated, created: false };
  }
  const utm = input.utm ?? {};
  const [lead] = await db
    .insert(leads)
    .values({
      orgId,
      customerId: input.customerId,
      title: input.title,
      serviceCategory: input.serviceCategory,
      source: input.source,
      campaign: utm.utm_campaign ?? null,
      utm,
      valueCents: input.valueCents ?? 0,
      locationId: input.locationId ?? null,
      notes: input.notes ?? null,
      stageKey: input.stageKey ?? "new",
      estimateId: input.estimateId ?? null,
      score: scoreLead({ source: input.source, valueCents: input.valueCents ?? 0, hasEstimate: Boolean(input.estimateId) }),
    })
    .returning();
  if (input.referralCode) {
    const [referrer] = await db.select().from(customers).where(and(eq(customers.orgId, orgId), eq(customers.referralCode, input.referralCode.toUpperCase()))).limit(1);
    if (referrer && referrer.id !== input.customerId) {
      await db.insert(referrals).values({ orgId, referrerCustomerId: referrer.id, referredCustomerId: input.customerId, referredLeadId: lead.id, code: input.referralCode.toUpperCase() });
      await db.update(customers).set({ referredByCustomerId: referrer.id }).where(and(eq(customers.id, input.customerId), isNull(customers.referredByCustomerId)));
    }
  }
  await logActivity(db, { orgId, type: "lead.created", summary: `New lead: ${input.title} (${input.source})`, customerId: input.customerId, leadId: lead.id, userId: opts.userId });
  await emitEvent(db, { orgId, type: "lead.created", entityType: "lead", entityId: lead.id, payload: { leadId: lead.id, customerId: input.customerId, source: input.source, serviceCategory: input.serviceCategory, estimateId: input.estimateId ?? null }, actorId: opts.userId });
  return { lead, created: true };
}

export function scoreLead(i: { source: string; valueCents: number; hasEstimate: boolean }) {
  let s = 10;
  if (i.hasEstimate) s += 30;
  if (i.valueCents >= 50000) s += 20;
  else if (i.valueCents >= 25000) s += 10;
  if (["referral", "repeat", "fleet"].includes(i.source)) s += 25;
  if (["instant_quote", "booking"].includes(i.source)) s += 15;
  return Math.min(100, s);
}

/** Merges `sourceId` into `targetId`, re-pointing every related record. Runs in the caller's transaction. */
export async function mergeCustomers(db: DbOrTx, orgId: string, targetId: string, sourceId: string, userId: string) {
  if (targetId === sourceId) throw new Error("Choose two different customers.");
  const both = await db.select().from(customers).where(and(eq(customers.orgId, orgId), inArray(customers.id, [targetId, sourceId])));
  if (both.length !== 2) throw new Error("Customers not found.");
  const source = both.find((c) => c.id === sourceId)!;
  const target = both.find((c) => c.id === targetId)!;
  const set = { customerId: targetId };
  await db.update(vehicles).set(set).where(eq(vehicles.customerId, sourceId));
  await db.update(properties).set(set).where(eq(properties.customerId, sourceId));
  await db.update(leads).set(set).where(eq(leads.customerId, sourceId));
  await db.update(estimates).set(set).where(eq(estimates.customerId, sourceId));
  await db.update(appointments).set(set).where(eq(appointments.customerId, sourceId));
  await db.update(jobs).set(set).where(eq(jobs.customerId, sourceId));
  await db.update(invoices).set(set).where(eq(invoices.customerId, sourceId));
  await db.update(payments).set(set).where(eq(payments.customerId, sourceId));
  await db.update(warranties).set(set).where(eq(warranties.customerId, sourceId));
  await db.update(warrantyClaims).set(set).where(eq(warrantyClaims.customerId, sourceId));
  await db.update(conversations).set(set).where(eq(conversations.customerId, sourceId));
  await db.update(activities).set(set).where(eq(activities.customerId, sourceId));
  await db.update(consentRecords).set(set).where(eq(consentRecords.customerId, sourceId));
  await db.update(feedback).set(set).where(eq(feedback.customerId, sourceId));
  await db.update(users).set(set).where(eq(users.customerId, sourceId));
  await db.update(creditNotes).set(set).where(eq(creditNotes.customerId, sourceId));
  await db.update(reviewInvitations).set(set).where(eq(reviewInvitations.customerId, sourceId));
  await db.delete(campaignRecipients).where(eq(campaignRecipients.customerId, sourceId));
  await db.update(referrals).set({ referrerCustomerId: targetId }).where(eq(referrals.referrerCustomerId, sourceId));
  await db.update(referrals).set({ referredCustomerId: targetId }).where(eq(referrals.referredCustomerId, sourceId));
  await db
    .update(customers)
    .set({
      email: target.email ?? source.email,
      phone: target.phone ?? source.phone,
      phoneNormalized: target.phoneNormalized ?? source.phoneNormalized,
      tags: Array.from(new Set([...target.tags, ...source.tags])),
      notes: [target.notes, source.notes].filter(Boolean).join("\n---\n") || null,
      marketingEmailOptIn: target.marketingEmailOptIn && source.marketingEmailOptIn,
      marketingSmsOptIn: target.marketingSmsOptIn && source.marketingSmsOptIn,
      smsOptedOut: target.smsOptedOut || source.smsOptedOut,
      emailOptedOut: target.emailOptedOut || source.emailOptedOut,
      updatedAt: new Date(),
    })
    .where(eq(customers.id, targetId));
  await db.update(customers).set({ mergedIntoId: targetId, deletedAt: new Date(), email: null, phone: null, phoneNormalized: null, referralCode: null }).where(eq(customers.id, sourceId));
  await audit(db, { orgId, userId, action: "customer.merge", entityType: "customer", entityId: targetId, summary: `Merged customer ${sourceId} into ${targetId}`, before: source, after: target });
  await logActivity(db, { orgId, type: "customer.merged", summary: "Duplicate customer record merged into this profile", customerId: targetId, userId });
}
