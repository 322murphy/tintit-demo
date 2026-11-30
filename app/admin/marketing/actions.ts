"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { campaigns, customers, discounts, leads, referrals, savedViews } from "@/lib/db/schema";
import { staffAction } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { audit } from "@/lib/services/core";
import { getSetting } from "@/lib/settings";
import { badRequest, notFound } from "@/lib/errors";
import { slugify } from "@/lib/utils";
import { localInputToUtc } from "@/lib/services/settings-admin";
import { approveCampaign, audiencePreview, loadCampaign, revokeApproval, scheduleCampaign, sendCampaignNow, sendTestMessage, updateReferral } from "@/lib/services/marketing";
import { normalizeSegment, type Segment } from "./constants";

function refresh(id?: string) {
  revalidatePath("/admin/marketing", "layout");
  if (id) revalidatePath(`/admin/marketing/campaigns/${id}`);
}

function segmentFromForm(form: FormData): Segment {
  return normalizeSegment({
    customerTypes: form.getAll("seg_customerTypes[]").map(String),
    tag: String(form.get("seg_tag") ?? ""),
    locationId: String(form.get("seg_locationId") ?? ""),
    lastJobBefore: String(form.get("seg_lastJobBefore") ?? ""),
    noJobMonths: form.get("seg_noJobMonths") ? Number(form.get("seg_noJobMonths")) : undefined,
    fleetOnly: form.get("seg_fleetOnly") === "on",
    openLeads: String(form.get("seg_openLeads") ?? ""),
  });
}

/** Live audience preview for the campaign builder (no writes). */
export async function previewAudienceAction(input: { channel: "email" | "sms"; segment: unknown }) {
  const ctx = await staffAction("marketing.view");
  const db = await getDb();
  const r = await audiencePreview(db, ctx.orgId, input.channel === "sms" ? "sms" : "email", input.segment, 20);
  return { matched: r.matched, eligible: r.eligible, noConsent: r.noConsent, missingContact: r.missingContact, preview: r.preview.map((p) => ({ id: p.id, name: [p.firstName, p.lastName].filter(Boolean).join(" ") || p.companyName || "Unnamed", contact: input.channel === "sms" ? (p.phone ?? "") : (p.email ?? ""), type: p.type })) };
}

const campaignSchema = z.object({
  id: zf.optUuid(),
  name: zf.req("Campaign name", 120),
  channel: z.enum(["email", "sms"]),
  kind: z.string().trim().max(40).default("promotional"),
  subject: zf.optStr(200),
  body: zf.req("Message", 5000),
  discountId: zf.optUuid(),
  utmCampaign: z.string().trim().max(80).default(""),
  cost: zf.money(),
});

export async function saveCampaign(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(campaignSchema, form, async (i) => {
    const ctx = await staffAction(i.id ? "marketing.update" : "marketing.create");
    if (i.channel === "email" && !i.subject) throw badRequest("Email campaigns need a subject.", { subject: "Required" });
    if (i.channel === "sms" && i.body.length > 640) throw badRequest("Keep SMS campaigns under 640 characters (4 segments).", { body: "Too long for SMS" });
    if (i.cost < 0) throw badRequest("Cost cannot be negative.", { cost: "0 or more" });
    const db = await getDb();
    if (i.discountId) {
      const [d] = await db.select({ id: discounts.id }).from(discounts).where(and(eq(discounts.id, i.discountId), eq(discounts.orgId, ctx.orgId))).limit(1);
      if (!d) throw badRequest("Unknown discount code.", { discountId: "Not found" });
    }
    const segment = segmentFromForm(form);
    const utm = slugify(i.utmCampaign || i.name);
    const values = { name: i.name, channel: i.channel, kind: i.kind, subject: i.channel === "email" ? i.subject : null, body: i.body, discountId: i.discountId, utmCampaign: utm, costCents: i.cost, segment };
    if (i.id) {
      const before = await loadCampaign(db, ctx.orgId, i.id);
      if (["sending", "sent", "cancelled"].includes(before.status)) {
        await db.update(campaigns).set({ costCents: i.cost }).where(eq(campaigns.id, i.id));
        await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "campaign.cost", entityType: "campaign", entityId: i.id, summary: `Cost recorded for “${before.name}”`, before: { costCents: before.costCents }, after: { costCents: i.cost } });
        refresh(i.id);
        return { message: "Cost saved. Sent campaigns can't be edited." };
      }
      const reapprove = before.status !== "draft";
      await db.update(campaigns).set({ ...values, ...(reapprove ? { status: "draft" as const, approvedBy: null, approvedAt: null, scheduledAt: null } : {}) }).where(eq(campaigns.id, i.id));
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "campaign.update", entityType: "campaign", entityId: i.id, summary: `Campaign “${i.name}” edited${reapprove ? " — approval cleared" : ""}`, before, after: values });
      refresh(i.id);
      return { message: reapprove ? "Saved. Because it changed after approval, it needs to be approved again." : "Campaign saved.", data: { id: i.id } };
    }
    const [created] = await db.insert(campaigns).values({ orgId: ctx.orgId, ...values, status: "draft", createdBy: ctx.userId }).returning();
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "campaign.create", entityType: "campaign", entityId: created.id, summary: `Campaign “${i.name}” created`, after: values });
    refresh();
    return { message: "Campaign created.", data: { id: created.id } };
  });
}

export async function sendTestAction(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid(), to: zf.req("Test recipient", 160) }), form, async ({ id, to }) => {
    const ctx = await staffAction("marketing.update");
    const db = await getDb();
    const c = await loadCampaign(db, ctx.orgId, id);
    if (c.channel === "email" && !z.string().email().safeParse(to).success) throw badRequest("Enter a valid email address.", { to: "Invalid email" });
    if (c.channel === "sms" && to.replace(/\D/g, "").length < 10) throw badRequest("Enter a mobile number with area code.", { to: "Invalid phone" });
    const r = await sendTestMessage(db, ctx, id, c.channel === "sms" ? `+${to.replace(/\D/g, "").replace(/^(\d{10})$/, "1$1")}` : to);
    refresh(id);
    if (r.status === "sent") return { message: `TEST sent to ${to}.` };
    if (r.status === "not_configured") return { message: `Not sent — ${c.channel === "email" ? "email (Resend)" : "SMS (Twilio)"} is not configured. The test was logged.` };
    return { ok: false, error: `Test failed: ${r.error ?? "provider error"}` };
  });
}

export async function approveCampaignAction(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid(), note: zf.optStr(1000) }), form, async ({ id, note }) => {
    const ctx = await staffAction("marketing.approve");
    const db = await getDb();
    const r = await approveCampaign(db, ctx, id, note);
    refresh(id);
    return { message: r.selfApproved ? "Approved. Note: you also created this campaign — a second reviewer is recommended." : "Approved. You can now send or schedule it." };
  });
}

export async function revokeApprovalAction(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("marketing.update");
    const db = await getDb();
    await revokeApproval(db, ctx, id);
    refresh(id);
    return { message: "Returned to draft." };
  });
}

export async function scheduleCampaignAction(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid(), scheduledAt: zf.req("Send time", 30) }), form, async ({ id, scheduledAt }) => {
    const ctx = await staffAction("marketing.update");
    const db = await getDb();
    const tz = (await getSetting(db, ctx.orgId, "regional")).timezone;
    const at = localInputToUtc(scheduledAt, tz);
    if (!at) throw badRequest("Choose a date and time.", { scheduledAt: "Required" });
    await scheduleCampaign(db, ctx, id, at);
    refresh(id);
    return { message: "Scheduled. It will be sent by the background worker at that time (outside quiet hours)." };
  });
}

export async function sendNowAction(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("marketing.update");
    const db = await getDb();
    const r = await sendCampaignNow(db, ctx, id);
    refresh(id);
    return { message: `Processed ${r.matched} matched customers; ${r.sent} delivered to the provider. See results below.` };
  });
}

export async function cancelCampaignAction(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("marketing.update");
    const db = await getDb();
    const c = await loadCampaign(db, ctx.orgId, id);
    if (!["draft", "approved", "scheduled"].includes(c.status)) throw badRequest("Only unsent campaigns can be cancelled.");
    await db.update(campaigns).set({ status: "cancelled", scheduledAt: null }).where(eq(campaigns.id, id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "campaign.cancel", entityType: "campaign", entityId: id, summary: `Cancelled “${c.name}”`, before: { status: c.status } });
    refresh(id);
    return { message: "Campaign cancelled." };
  });
}

export async function deleteCampaignAction(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("marketing.delete");
    const db = await getDb();
    const c = await loadCampaign(db, ctx.orgId, id);
    if (!["draft", "cancelled"].includes(c.status) || c.sentAt) throw badRequest("Only drafts or cancelled campaigns that were never sent can be deleted.");
    await db.delete(campaigns).where(eq(campaigns.id, id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "campaign.delete", entityType: "campaign", entityId: id, summary: `Deleted campaign “${c.name}”`, before: c });
    refresh();
    return { message: "Deleted." };
  });
}

/* ─────────────────────────────── Contact lists ─────────────────────────────── */

export async function saveContactList(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ name: zf.req("List name", 80) }), form, async ({ name }) => {
    const ctx = await staffAction("marketing.create");
    const segment = segmentFromForm(form);
    const db = await getDb();
    const [created] = await db.insert(savedViews).values({ orgId: ctx.orgId, userId: ctx.userId, module: "marketing", name, query: JSON.stringify(segment) }).returning();
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "marketing.list.create", entityType: "saved_view", entityId: created.id, summary: `Contact list “${name}” saved`, after: segment });
    refresh();
    return { message: `Saved as contact list “${name}”.` };
  });
}

export async function deleteContactList(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("marketing.delete");
    const db = await getDb();
    const [v] = await db.select().from(savedViews).where(and(eq(savedViews.id, id), eq(savedViews.orgId, ctx.orgId), eq(savedViews.module, "marketing"))).limit(1);
    if (!v) throw notFound("List");
    await db.delete(savedViews).where(eq(savedViews.id, id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "marketing.list.delete", entityType: "saved_view", entityId: id, summary: `Contact list “${v.name}” deleted`, before: v });
    refresh();
    return { message: "List deleted." };
  });
}

/* ─────────────────────────────── Referrals ─────────────────────────────── */

export async function recordReferral(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ referrerCustomerId: zf.uuid(), referredCustomerId: zf.optUuid(), referredLeadId: zf.optUuid(), code: z.string().trim().max(40).default("") }), form, async (i) => {
    const ctx = await staffAction("marketing.create");
    if (i.referredCustomerId && i.referredCustomerId === i.referrerCustomerId) throw badRequest("A customer can't refer themselves.", { referredCustomerId: "Same as referrer" });
    const db = await getDb();
    const [ref] = await db.select().from(customers).where(and(eq(customers.id, i.referrerCustomerId), eq(customers.orgId, ctx.orgId))).limit(1);
    if (!ref) throw badRequest("Choose the referring customer.", { referrerCustomerId: "Required" });
    if (i.referredCustomerId) {
      const [c] = await db.select({ id: customers.id }).from(customers).where(and(eq(customers.id, i.referredCustomerId), eq(customers.orgId, ctx.orgId))).limit(1);
      if (!c) throw badRequest("Unknown referred customer.", { referredCustomerId: "Not found" });
    }
    if (i.referredLeadId) {
      const [l] = await db.select({ id: leads.id }).from(leads).where(and(eq(leads.id, i.referredLeadId), eq(leads.orgId, ctx.orgId))).limit(1);
      if (!l) throw badRequest("Unknown lead.", { referredLeadId: "Not found" });
    }
    const code = (i.code || ref.referralCode || "MANUAL").toUpperCase();
    const [created] = await db.insert(referrals).values({ orgId: ctx.orgId, referrerCustomerId: ref.id, referredCustomerId: i.referredCustomerId, referredLeadId: i.referredLeadId, code }).returning();
    if (i.referredCustomerId) await db.update(customers).set({ referredByCustomerId: ref.id }).where(and(eq(customers.id, i.referredCustomerId), eq(customers.orgId, ctx.orgId)));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "referral.create", entityType: "referral", entityId: created.id, summary: `Referral recorded (${code})` });
    refresh();
    return { message: "Referral recorded." };
  });
}

export async function updateReferralAction(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid(), status: z.enum(["converted", "rewarded", "pending"]), reward: zf.money().optional() }), form, async (i) => {
    const ctx = await staffAction("marketing.update");
    const db = await getDb();
    await updateReferral(db, ctx, i.id, i.status, i.reward);
    refresh();
    return { message: i.status === "rewarded" ? "Marked rewarded." : i.status === "converted" ? "Marked converted." : "Reset to pending." };
  });
}
