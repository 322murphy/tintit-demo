import "server-only";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lte, ne, not, or, sql, type SQL } from "drizzle-orm";
import type { Db, DbOrTx } from "@/lib/db";
import {
  campaignRecipients,
  campaigns,
  consentRecords,
  customers,
  discounts,
  feedback,
  jobs,
  leads,
  payments,
  referrals,
  testimonials,
} from "@/lib/db/schema";
import { getSetting, getSettings } from "@/lib/settings";
import { badRequest, notFound } from "@/lib/errors";
import { brandedEmailHtml, sendEmail } from "@/lib/integrations/email";
import { sendSms } from "@/lib/integrations/sms";
import { customerName } from "@/lib/utils";
import { normalizeSegment, type Segment } from "@/app/admin/marketing/constants";
import { renderTemplate, sendToCustomer } from "./messaging";
import { audit, logActivity } from "./core";
import { getMarketingPrefs, inQuietHours, type Actor } from "./settings-admin";

type Channel = "email" | "sms";
type Campaign = typeof campaigns.$inferSelect;

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

/* ─────────────────────────────── Audience ─────────────────────────────── */

const COMPLETED_JOB = sql`('completed','ready_for_pickup','delivered','closed')`;

export function segmentWhere(orgId: string, seg: Segment): SQL {
  const where: SQL[] = [eq(customers.orgId, orgId), isNull(customers.deletedAt), isNull(customers.mergedIntoId)];
  if (seg.customerTypes?.length) where.push(inArray(customers.type, seg.customerTypes as never[]));
  if (seg.tag) where.push(sql`${customers.tags} ? ${seg.tag}`);
  if (seg.locationId) where.push(eq(customers.locationId, seg.locationId));
  if (seg.lastJobBefore) {
    where.push(
      sql`(select max(coalesce(j.completed_at, j.delivered_at, j.created_at)) from jobs j where j.customer_id = ${customers.id} and j.status in ${COMPLETED_JOB}) < ${seg.lastJobBefore}::date`,
    );
  }
  if (seg.noJobMonths) {
    where.push(sql`exists (select 1 from jobs j where j.customer_id = ${customers.id})`);
    where.push(sql`not exists (select 1 from jobs j where j.customer_id = ${customers.id} and coalesce(j.completed_at, j.created_at) > now() - make_interval(months => ${seg.noJobMonths}::int))`);
  }
  if (seg.fleetOnly) where.push(or(isNotNull(customers.fleetAccountId), inArray(customers.type, ["fleet", "dealership"]))!);
  if (seg.openLeads) {
    where.push(
      seg.openLeads === "any"
        ? sql`exists (select 1 from leads l where l.customer_id = ${customers.id} and l.status = 'open')`
        : sql`exists (select 1 from leads l where l.customer_id = ${customers.id} and l.status = 'open' and l.service_category = ${seg.openLeads})`,
    );
  }
  return and(...where)!;
}

export function consentWhere(channel: Channel): SQL {
  return channel === "email" ? and(eq(customers.marketingEmailOptIn, true), eq(customers.emailOptedOut, false))! : and(eq(customers.marketingSmsOptIn, true), eq(customers.smsOptedOut, false))!;
}

export function contactWhere(channel: Channel): SQL {
  return channel === "email" ? sql`coalesce(${customers.email}, '') <> ''` : sql`coalesce(${customers.phoneNormalized}, ${customers.phone}, '') <> ''`;
}

async function count(db: DbOrTx, where: SQL) {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(customers).where(where);
  return r?.n ?? 0;
}

export async function audiencePreview(db: DbOrTx, orgId: string, channel: Channel, rawSegment: unknown, limit = 20) {
  const seg = normalizeSegment(rawSegment);
  const base = segmentWhere(orgId, seg);
  const eligibleWhere = and(base, consentWhere(channel), contactWhere(channel))!;
  const [matched, eligible, missingContact] = await Promise.all([count(db, base), count(db, eligibleWhere), count(db, and(base, not(contactWhere(channel)))!)]);
  const preview = await db
    .select({ id: customers.id, firstName: customers.firstName, lastName: customers.lastName, companyName: customers.companyName, email: customers.email, phone: customers.phone, type: customers.type })
    .from(customers)
    .where(eligibleWhere)
    .orderBy(asc(customers.lastName), asc(customers.firstName))
    .limit(limit);
  return { segment: seg, matched, eligible, missingContact, noConsent: Math.max(0, matched - eligible - missingContact), preview };
}

/* ─────────────────────────────── Rendering ─────────────────────────────── */

export function withUtm(url: string, utmCampaign: string | null, channel: Channel) {
  if (!utmCampaign) return url;
  const u = new URL(url);
  u.searchParams.set("utm_source", channel === "sms" ? "sms" : "email");
  u.searchParams.set("utm_medium", channel === "sms" ? "sms" : "email");
  u.searchParams.set("utm_campaign", utmCampaign);
  return u.toString();
}

async function campaignContext(db: DbOrTx, c: Campaign) {
  const s = await getSettings(db, c.orgId);
  const [disc] = c.discountId ? await db.select().from(discounts).where(eq(discounts.id, c.discountId)).limit(1) : [];
  const ch = c.channel as Channel;
  const base = {
    companyName: s.company.name,
    companyPhone: s.company.phone,
    quoteUrl: withUtm(`${appUrl()}/quote`, c.utmCampaign, ch),
    bookUrl: withUtm(`${appUrl()}/book`, c.utmCampaign, ch),
    portalUrl: `${appUrl()}/portal`,
    reviewUrl: s.company.googleReviewUrl,
    code: disc?.code ?? "",
  };
  return { base, company: s.company, discount: disc ?? null };
}

export function renderCampaign(c: Pick<Campaign, "subject" | "body">, vars: Record<string, string>) {
  return { subject: c.subject ? renderTemplate(c.subject, vars) : null, body: renderTemplate(c.body, vars) };
}

/* ─────────────────────────────── Workflow ─────────────────────────────── */

export async function loadCampaign(db: DbOrTx, orgId: string, id: string) {
  const [c] = await db.select().from(campaigns).where(and(eq(campaigns.id, id), eq(campaigns.orgId, orgId))).limit(1);
  if (!c) throw notFound("Campaign");
  return c;
}

/** Sends a clearly-labeled TEST to a staff-entered address. Never touches customer records. */
export async function sendTestMessage(db: DbOrTx, actor: Actor, id: string, to: string) {
  const c = await loadCampaign(db, actor.orgId, id);
  const { base, company } = await campaignContext(db, c);
  const vars = { ...base, firstName: "Alex", customerName: "Alex Sample" };
  const { subject, body } = renderCampaign(c, vars);
  const result =
    c.channel === "email"
      ? await sendEmail({ to, subject: `[TEST] ${subject ?? company.name}`, text: `TEST MESSAGE — not sent to customers.\n\n${body}`, html: brandedEmailHtml({ companyName: company.name, body: `TEST MESSAGE — not sent to customers.\n\n${body}`, footer: `${company.name} · Reply STOP or use the unsubscribe link to opt out.` }) })
      : await sendSms({ to, body: `[TEST] ${body}\nReply STOP to opt out.` });
  await logActivity(db, { orgId: actor.orgId, type: "campaign.test_send", summary: `TEST of campaign “${c.name}” to ${to}: ${result.status}`, body, userId: actor.userId, meta: { campaignId: c.id, channel: c.channel, to, status: result.status, error: result.error ?? null } });
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "campaign.test_send", entityType: "campaign", entityId: c.id, summary: `Test ${c.channel} to ${to}: ${result.status}` });
  return result;
}

export async function approveCampaign(db: DbOrTx, actor: Actor, id: string, note: string | null) {
  const c = await loadCampaign(db, actor.orgId, id);
  if (c.status !== "draft") throw badRequest(`Only draft campaigns can be approved (this one is ${c.status}).`);
  const prefs = await getMarketingPrefs(db, actor.orgId);
  if (prefs.requireApprovalNote && !note) throw badRequest("An approval note is required (Settings → Marketing preferences).", { note: "Required" });
  const selfApproved = c.createdBy === actor.userId;
  await db.update(campaigns).set({ status: "approved", approvedBy: actor.userId, approvedAt: new Date() }).where(eq(campaigns.id, id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "campaign.approve", entityType: "campaign", entityId: id, summary: `Approved campaign “${c.name}”${selfApproved ? " (approved by its creator)" : ""}`, reason: note, before: { status: c.status }, after: { status: "approved" } });
  return { selfApproved };
}

export async function revokeApproval(db: DbOrTx, actor: Actor, id: string) {
  const c = await loadCampaign(db, actor.orgId, id);
  if (!["approved", "scheduled"].includes(c.status)) throw badRequest("Only approved or scheduled campaigns can be returned to draft.");
  await db.update(campaigns).set({ status: "draft", approvedBy: null, approvedAt: null, scheduledAt: null }).where(eq(campaigns.id, id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "campaign.revoke", entityType: "campaign", entityId: id, summary: `Returned “${c.name}” to draft`, before: { status: c.status } });
}

export async function scheduleCampaign(db: DbOrTx, actor: Actor, id: string, at: Date) {
  const c = await loadCampaign(db, actor.orgId, id);
  if (!["approved", "scheduled"].includes(c.status) || !c.approvedAt) throw badRequest("Approve the campaign before scheduling it.");
  if (at.getTime() < Date.now() + 60_000) throw badRequest("Choose a time at least a minute from now.", { scheduledAt: "Must be in the future" });
  await db.update(campaigns).set({ status: "scheduled", scheduledAt: at }).where(eq(campaigns.id, id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "campaign.schedule", entityType: "campaign", entityId: id, summary: `Scheduled “${c.name}”`, after: { scheduledAt: at.toISOString() } });
}

export async function quietHoursBlock(db: DbOrTx, orgId: string, now = new Date()) {
  const prefs = await getMarketingPrefs(db, orgId);
  if (!prefs.enforceQuietHours) return null;
  const tz = (await getSetting(db, orgId, "regional")).timezone;
  return inQuietHours(now, tz, prefs.quietHoursStart, prefs.quietHoursEnd) ? `${prefs.quietHoursStart}–${prefs.quietHoursEnd}` : null;
}

/** Claims and delivers an approved campaign now. */
export async function sendCampaignNow(db: Db, actor: Actor, id: string) {
  const c = await loadCampaign(db, actor.orgId, id);
  if (!["approved", "scheduled"].includes(c.status) || !c.approvedAt) throw badRequest("Approve the campaign before sending.");
  const quiet = await quietHoursBlock(db, actor.orgId);
  if (quiet) throw badRequest(`Marketing quiet hours are in effect (${quiet}). Schedule the campaign instead.`);
  const claimed = await db
    .update(campaigns)
    .set({ status: "sending", sentAt: new Date() })
    .where(and(eq(campaigns.id, id), inArray(campaigns.status, ["approved", "scheduled"])))
    .returning();
  if (!claimed.length) throw badRequest("This campaign is already being sent.");
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "campaign.send", entityType: "campaign", entityId: id, summary: `Started sending “${c.name}”` });
  return deliverCampaign(db, id);
}

const RECIPIENT_STATUS: Record<string, (typeof campaignRecipients.$inferInsert)["status"]> = {
  sent: "sent",
  delivered: "sent",
  queued: "sent",
  not_configured: "not_configured",
  blocked_consent: "skipped_consent",
  test_mode: "test_mode",
  failed: "failed",
};

/**
 * Creates one recipient row per matched customer (unique per campaign), marks
 * non-consented customers skipped, then sends pending rows in chunks. Safe to
 * re-run: only pending rows are sent.
 */
export async function deliverCampaign(db: Db, campaignId: string) {
  const [c] = await db.select().from(campaigns).where(eq(campaigns.id, campaignId)).limit(1);
  if (!c) throw notFound("Campaign");
  const channel = c.channel as Channel;
  const seg = normalizeSegment(c.segment);
  const matched = await db
    .select({ id: customers.id, email: customers.email, phone: customers.phone, phoneNormalized: customers.phoneNormalized, firstName: customers.firstName, lastName: customers.lastName, companyName: customers.companyName, me: customers.marketingEmailOptIn, ms: customers.marketingSmsOptIn, eo: customers.emailOptedOut, so: customers.smsOptedOut })
    .from(customers)
    .where(segmentWhere(c.orgId, seg));

  for (let i = 0; i < matched.length; i += 100) {
    const chunk = matched.slice(i, i + 100);
    await db
      .insert(campaignRecipients)
      .values(
        chunk.map((m) => {
          const consent = channel === "email" ? m.me && !m.eo : m.ms && !m.so;
          const contact = channel === "email" ? Boolean(m.email) : Boolean(m.phoneNormalized ?? m.phone);
          return {
            campaignId: c.id,
            customerId: m.id,
            status: !contact ? ("failed" as const) : !consent ? ("skipped_consent" as const) : ("pending" as const),
            error: !contact ? `No ${channel === "email" ? "email address" : "mobile number"} on file` : !consent ? `No marketing ${channel} consent` : null,
          };
        }),
      )
      .onConflictDoNothing();
  }

  const { base } = await campaignContext(db, c);
  let sent = 0;
  for (;;) {
    const pending = await db
      .select({ r: campaignRecipients, c: customers })
      .from(campaignRecipients)
      .innerJoin(customers, eq(customers.id, campaignRecipients.customerId))
      .where(and(eq(campaignRecipients.campaignId, c.id), eq(campaignRecipients.status, "pending")))
      .limit(25);
    if (!pending.length) break;
    for (const { r, c: cust } of pending) {
      const vars = { ...base, firstName: cust.firstName ?? customerName(cust), customerName: customerName(cust) };
      const { subject, body } = renderCampaign(c, vars);
      try {
        const msg = await sendToCustomer(db, { orgId: c.orgId, customerId: cust.id, channel, category: "marketing", subject, body, templateKey: `campaign:${c.id}`, live: true });
        const status = RECIPIENT_STATUS[msg.status] ?? "failed";
        await db.update(campaignRecipients).set({ status, messageId: msg.id, sentAt: status === "sent" ? new Date() : null, error: msg.error }).where(eq(campaignRecipients.id, r.id));
        if (status === "sent") sent++;
      } catch (err) {
        await db.update(campaignRecipients).set({ status: "failed", error: err instanceof Error ? err.message.slice(0, 300) : "Send failed" }).where(eq(campaignRecipients.id, r.id));
      }
    }
  }
  await db.update(campaigns).set({ status: "sent", sentAt: c.sentAt ?? new Date() }).where(eq(campaigns.id, c.id));
  return { matched: matched.length, sent };
}

/** Called by /api/cron/tick: delivers approved campaigns whose scheduled time has passed (outside quiet hours). */
export async function sendDueCampaigns(db: Db) {
  const due = await db
    .select()
    .from(campaigns)
    .where(and(eq(campaigns.status, "scheduled"), lte(campaigns.scheduledAt, new Date()), isNotNull(campaigns.approvedAt)))
    .orderBy(asc(campaigns.scheduledAt))
    .limit(5);
  const out = { due: due.length, sent: 0, deferred: 0, recipients: 0 };
  for (const c of due) {
    if (await quietHoursBlock(db, c.orgId)) {
      out.deferred++;
      continue;
    }
    const claimed = await db
      .update(campaigns)
      .set({ status: "sending", sentAt: new Date() })
      .where(and(eq(campaigns.id, c.id), eq(campaigns.status, "scheduled")))
      .returning();
    if (!claimed.length) continue;
    const r = await deliverCampaign(db, c.id);
    await audit(db, { orgId: c.orgId, action: "campaign.send_scheduled", entityType: "campaign", entityId: c.id, summary: `Scheduled campaign “${c.name}” sent to ${r.sent} recipients` });
    out.sent++;
    out.recipients += r.sent;
  }
  return out;
}

/* ─────────────────────────────── Results ─────────────────────────────── */

export async function campaignResults(db: DbOrTx, c: Campaign) {
  const byStatus = await db
    .select({ status: campaignRecipients.status, n: sql<number>`count(*)::int` })
    .from(campaignRecipients)
    .where(eq(campaignRecipients.campaignId, c.id))
    .groupBy(campaignRecipients.status);
  const totals = Object.fromEntries(byStatus.map((r) => [r.status, r.n])) as Record<string, number>;
  const recipientIds = db.select({ id: campaignRecipients.customerId }).from(campaignRecipients).where(and(eq(campaignRecipients.campaignId, c.id), eq(campaignRecipients.status, "sent")));
  const [leadRow] = c.utmCampaign
    ? await db
        .select({ n: sql<number>`count(*)::int` })
        .from(leads)
        .where(and(eq(leads.orgId, c.orgId), or(eq(leads.campaign, c.utmCampaign), sql`${leads.utm}->>'utm_campaign' = ${c.utmCampaign}`)))
    : [{ n: 0 }];
  let conversions = 0;
  let revenueCents = 0;
  let unsubscribes = 0;
  if (c.sentAt) {
    const [pay] = await db
      .select({ customers: sql<number>`count(distinct ${payments.customerId})::int`, revenue: sql<number>`coalesce(sum(${payments.amountCents}), 0)::int` })
      .from(payments)
      .where(and(eq(payments.orgId, c.orgId), inArray(payments.status, ["succeeded", "partially_refunded"]), gt(payments.receivedAt, c.sentAt), inArray(payments.customerId, recipientIds)));
    conversions = pay?.customers ?? 0;
    revenueCents = pay?.revenue ?? 0;
    const [uns] = await db
      .select({ n: sql<number>`count(distinct ${consentRecords.customerId})::int` })
      .from(consentRecords)
      .where(
        and(
          eq(consentRecords.orgId, c.orgId),
          eq(consentRecords.granted, false),
          eq(consentRecords.channel, c.channel as Channel),
          gt(consentRecords.createdAt, c.sentAt),
          inArray(consentRecords.customerId, db.select({ id: campaignRecipients.customerId }).from(campaignRecipients).where(eq(campaignRecipients.campaignId, c.id))),
        ),
      );
    unsubscribes = uns?.n ?? 0;
  }
  const total = Object.values(totals).reduce((s, n) => s + n, 0);
  return { totals, total, leads: leadRow?.n ?? 0, conversions, revenueCents, unsubscribes };
}

export async function campaignRecipientsList(db: DbOrTx, campaignId: string, limit = 100) {
  return db
    .select({ r: campaignRecipients, c: { id: customers.id, firstName: customers.firstName, lastName: customers.lastName, companyName: customers.companyName, email: customers.email, phone: customers.phone } })
    .from(campaignRecipients)
    .innerJoin(customers, eq(customers.id, campaignRecipients.customerId))
    .where(eq(campaignRecipients.campaignId, campaignId))
    .orderBy(desc(campaignRecipients.sentAt))
    .limit(limit);
}

/* ─────────────────────────────── Referrals ─────────────────────────────── */

export async function referralSummary(db: DbOrTx, orgId: string) {
  const rows = await db
    .select({ status: referrals.status, n: sql<number>`count(*)::int`, rewards: sql<number>`coalesce(sum(${referrals.rewardCents}), 0)::int` })
    .from(referrals)
    .where(eq(referrals.orgId, orgId))
    .groupBy(referrals.status);
  const by = (s: string) => rows.find((r) => r.status === s)?.n ?? 0;
  const total = rows.reduce((s, r) => s + r.n, 0);
  const converted = by("converted") + by("rewarded");
  return { total, pending: by("pending"), converted, rewarded: by("rewarded"), rewardsCents: rows.reduce((s, r) => s + r.rewards, 0), conversionRate: total ? converted / total : 0 };
}

export async function updateReferral(db: DbOrTx, actor: Actor, id: string, status: "converted" | "rewarded" | "pending", rewardCents?: number) {
  const [r] = await db.select().from(referrals).where(and(eq(referrals.id, id), eq(referrals.orgId, actor.orgId))).limit(1);
  if (!r) throw notFound("Referral");
  if (status === "rewarded" && (rewardCents === undefined || rewardCents <= 0)) throw badRequest("Enter the reward amount.", { rewardCents: "Required" });
  const patch = { status, ...(status === "rewarded" ? { rewardCents } : {}) };
  await db.update(referrals).set(patch).where(eq(referrals.id, id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: `referral.${status}`, entityType: "referral", entityId: id, summary: `Referral ${r.code} → ${status}`, before: { status: r.status, rewardCents: r.rewardCents }, after: patch });
}

/* ─────────────────────────────── Reputation ─────────────────────────────── */

export async function loadFeedback(db: DbOrTx, orgId: string, id: string) {
  const [f] = await db.select().from(feedback).where(and(eq(feedback.id, id), eq(feedback.orgId, orgId))).limit(1);
  if (!f) throw notFound("Feedback");
  return f;
}

export async function setFeedbackStatus(db: DbOrTx, actor: Actor, id: string, status: "new" | "reviewed" | "complaint_open" | "resolved", resolutionNote?: string | null) {
  const f = await loadFeedback(db, actor.orgId, id);
  if (status === "resolved" && !resolutionNote?.trim()) throw badRequest("Describe how the issue was resolved.", { resolutionNote: "Required" });
  const patch =
    status === "resolved"
      ? { status, resolutionNote: resolutionNote!.trim(), resolvedBy: actor.userId, resolvedAt: new Date() }
      : { status, ...(status === "complaint_open" ? { resolvedAt: null, resolvedBy: null } : {}) };
  await db.update(feedback).set(patch).where(eq(feedback.id, id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: `feedback.${status}`, entityType: "feedback", entityId: id, summary: `Feedback marked ${status.replace("_", " ")}`, before: { status: f.status, resolutionNote: f.resolutionNote }, after: patch });
  if (status === "complaint_open" || status === "resolved") {
    await logActivity(db, { orgId: actor.orgId, type: `feedback.${status}`, summary: status === "resolved" ? "Complaint resolved" : "Complaint opened from feedback", body: resolutionNote ?? null, customerId: f.customerId, jobId: f.jobId, userId: actor.userId });
  }
}

export async function saveFeedbackResponse(db: DbOrTx, actor: Actor, id: string, input: { responseDraft: string | null; canPublish: boolean }) {
  const f = await loadFeedback(db, actor.orgId, id);
  await db.update(feedback).set(input).where(eq(feedback.id, id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "feedback.update", entityType: "feedback", entityId: id, summary: "Feedback response / publish permission updated", before: { responseDraft: f.responseDraft, canPublish: f.canPublish }, after: input });
}

/** Creates a pending, verified testimonial from feedback — only with the customer's recorded permission. */
export async function publishFeedbackAsTestimonial(db: DbOrTx, actor: Actor, id: string) {
  const f = await loadFeedback(db, actor.orgId, id);
  if (!f.canPublish) throw badRequest("Record the customer's permission to publish before creating a testimonial.");
  if (!f.comment?.trim()) throw badRequest("This feedback has no comment to publish.");
  const [existing] = await db.select({ id: testimonials.id }).from(testimonials).where(and(eq(testimonials.orgId, actor.orgId), eq(testimonials.customerId, f.customerId), eq(testimonials.body, f.comment))).limit(1);
  if (existing) throw badRequest("A testimonial from this feedback already exists. Review it in Website CMS → Testimonials.");
  const [c] = await db.select().from(customers).where(eq(customers.id, f.customerId)).limit(1);
  const author = c ? [c.firstName, c.lastName ? `${c.lastName[0]}.` : null].filter(Boolean).join(" ") || c.companyName || "Customer" : "Customer";
  const [t] = await db
    .insert(testimonials)
    .values({ orgId: actor.orgId, authorName: author, body: f.comment.trim(), rating: f.rating, source: "feedback", customerId: f.customerId, jobId: f.jobId, status: "pending", isVerified: true })
    .returning();
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "feedback.publish_testimonial", entityType: "testimonial", entityId: t.id, summary: `Testimonial created from feedback (pending approval)`, after: { feedbackId: f.id } });
  return t;
}

export async function recentOptOuts(db: DbOrTx, orgId: string, limit = 50) {
  return db
    .select({ r: consentRecords, c: { id: customers.id, firstName: customers.firstName, lastName: customers.lastName, companyName: customers.companyName } })
    .from(consentRecords)
    .innerJoin(customers, eq(customers.id, consentRecords.customerId))
    .where(and(eq(consentRecords.orgId, orgId), eq(consentRecords.granted, false)))
    .orderBy(desc(consentRecords.createdAt))
    .limit(limit);
}

export async function latestJobFor(db: DbOrTx, customerId: string) {
  const [j] = await db.select().from(jobs).where(and(eq(jobs.customerId, customerId), ne(jobs.status, "cancelled"))).orderBy(desc(jobs.createdAt)).limit(1);
  return j ?? null;
}
