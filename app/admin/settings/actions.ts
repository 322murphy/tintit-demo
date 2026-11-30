"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { featureFlags, filmProducts, users } from "@/lib/db/schema";
import { destroySession, staffAction } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { audit } from "@/lib/services/core";
import { getSetting } from "@/lib/settings";
import { badRequest, notFound } from "@/lib/errors";
import {
  assertSensitive,
  completeStepFromForm,
  csvList,
  markOnboardingStep,
  patchSetting,
  saveMarketingPrefs,
  testIntegration,
  updateSequence,
  zHex,
  zPct,
  zTime,
  zUrlOrPath,
} from "@/lib/services/settings-admin";

const s = (max = 500) => z.string().trim().max(max).default("");

function refresh() {
  revalidatePath("/admin/settings", "layout");
  revalidatePath("/admin/onboarding", "layout");
}

/* ─────────────────────────────── Company & branding ─────────────────────────────── */

const companySchema = z.object({
  name: zf.req("Business name", 120),
  legalName: s(160),
  tagline: s(200),
  phone: s(30),
  smsPhone: s(30),
  email: s(160),
  website: s(300),
  "social.facebook": s(300),
  "social.instagram": s(300),
  "social.tiktok": s(300),
  "social.youtube": s(300),
  "social.x": s(300),
  googleBusinessUrl: s(500),
  googleReviewUrl: s(500),
  serviceAreaSummary: s(1000),
  filmBrands: s(500),
});

export async function saveCompany(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(companySchema, form, async (i) => {
    const ctx = await staffAction("settings.update");
    const db = await getDb();
    await patchSetting(db, ctx, "company", {
      name: i.name,
      legalName: i.legalName,
      tagline: i.tagline,
      phone: i.phone,
      smsPhone: i.smsPhone,
      email: i.email.toLowerCase(),
      website: i.website,
      social: { facebook: i["social.facebook"], instagram: i["social.instagram"], tiktok: i["social.tiktok"], youtube: i["social.youtube"], x: i["social.x"] },
      googleBusinessUrl: i.googleBusinessUrl,
      googleReviewUrl: i.googleReviewUrl,
      serviceAreaSummary: i.serviceAreaSummary,
      filmBrands: csvList(i.filmBrands),
    }, "Company profile updated");
    await completeStepFromForm(db, ctx, form);
    refresh();
    return { message: "Company profile saved." };
  });
}

const brandingSchema = z.object({
  primary: zHex(),
  secondary: zHex(),
  accent: zHex(),
  headingFont: z.enum(["barlow", "oswald", "inter"]),
  logoUrl: zUrlOrPath(),
  faviconUrl: zUrlOrPath(),
});

export async function saveBranding(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(brandingSchema, form, async (i) => {
    const ctx = await staffAction("settings.update");
    const db = await getDb();
    await db.transaction(async (tx) => {
      await patchSetting(tx, ctx, "branding", { primary: i.primary.toUpperCase(), secondary: i.secondary.toUpperCase(), accent: i.accent.toUpperCase(), headingFont: i.headingFont }, "Brand colors updated");
      await patchSetting(tx, ctx, "company", { logoUrl: i.logoUrl || "/brand/tint-it-logo.png", faviconUrl: i.faviconUrl || "/icon.png" }, "Logo / favicon updated");
      await completeStepFromForm(tx, ctx, form);
    });
    refresh();
    revalidatePath("/", "layout");
    return { message: "Branding saved. The website and documents use the new colors on the next page load." };
  });
}

const regionalSchema = z.object({
  timezone: zf.req("Time zone", 64).refine((tz) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Unknown IANA time zone"),
  currency: z.enum(["USD", "CAD", "MXN", "EUR", "GBP", "AUD"]),
  locale: z.enum(["en-US", "en-CA", "es-US", "fr-CA", "en-GB", "en-AU"]),
});

export async function saveRegional(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(regionalSchema, form, async (i) => {
    const ctx = await staffAction("settings.update");
    const db = await getDb();
    await patchSetting(db, ctx, "regional", i, "Regional settings updated");
    refresh();
    return { message: "Regional settings saved." };
  });
}

/* ─────────────────────────────── Pricing ─────────────────────────────── */

const pricingSchema = z.object({
  depositType: z.enum(["percent", "fixed", "none"]),
  depositPercent: s(10),
  depositFixed: zf.money(),
  depositMinimumCents: zf.money(),
  minimumOrderCents: zf.money(),
  quoteValidityDays: zf.int(1, 365),
  requireDepositToBook: zf.bool(),
  allowPayAtShop: zf.bool(),
  showPricesPublicly: zf.bool(),
});

export async function savePricing(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(pricingSchema, form, async (i) => {
    const ctx = await staffAction("settings.update");
    let depositValue = 0;
    if (i.depositType === "percent") {
      const pct = zPct(100).safeParse(i.depositPercent || "0");
      if (!pct.success) throw badRequest("Enter the deposit percentage.", { depositPercent: pct.error.issues[0]?.message ?? "Invalid" });
      depositValue = pct.data;
    } else if (i.depositType === "fixed") depositValue = i.depositFixed;
    if (i.depositType !== "none" && depositValue <= 0) throw badRequest("Enter a deposit amount greater than zero, or choose “No deposit”.", { [i.depositType === "percent" ? "depositPercent" : "depositFixed"]: "Must be greater than zero" });
    if (i.requireDepositToBook && i.depositType === "none") throw badRequest("Choose a deposit type or turn off “Require a deposit to book”.", { depositType: "Deposit required for booking" });
    const db = await getDb();
    await patchSetting(db, ctx, "pricing", {
      depositType: i.depositType,
      depositValue,
      depositMinimumCents: i.depositMinimumCents,
      minimumOrderCents: i.minimumOrderCents,
      quoteValidityDays: i.quoteValidityDays,
      requireDepositToBook: i.requireDepositToBook,
      allowPayAtShop: i.allowPayAtShop,
      showPricesPublicly: i.showPricesPublicly,
    }, "Pricing & deposit rules updated");
    await completeStepFromForm(db, ctx, form);
    refresh();
    return { message: "Pricing & payment rules saved." };
  });
}

const archSchema = z.object({
  laborRateCents: zf.money(),
  minutesPerSqft: zf.num(0),
  removalMinutesPerSqft: zf.num(0),
  wasteBps: zPct(50),
  trimAllowanceIn: zf.num(0),
  overheadBps: zPct(100),
  marginBps: zPct(80),
  minimumProjectCents: zf.money(),
  travelPerMileCents: zf.money(),
  ladderFeeCents: zf.money(),
  liftDayCents: zf.money(),
  scaffoldDayCents: zf.money(),
  removalMaterialPerSqftCents: zf.money(),
});

export async function saveArchitectural(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(archSchema, form, async (i) => {
    const ctx = await staffAction("settings.update");
    const db = await getDb();
    await patchSetting(db, ctx, "architectural", i, "Residential & commercial estimating rules updated");
    refresh();
    return { message: "Estimating rules saved. New residential and commercial estimates use these values." };
  });
}

/* ─────────────────────────────── Policies & documents ─────────────────────────────── */

const LEGAL_FIELDS = ["cancellationPolicy", "refundPolicy", "warrantyPolicy", "estimateTerms", "bookingTerms", "privacyPolicy", "termsOfService", "accessibilityStatement", "aftercare"] as const;

export async function savePolicyText(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ field: z.enum(LEGAL_FIELDS), value: z.string().trim().max(20000) }), form, async ({ field, value }) => {
    const ctx = await staffAction("settings.update");
    const db = await getDb();
    const cur = await getSetting(db, ctx.orgId, "policies");
    const changed = cur[field] !== value;
    await patchSetting(db, ctx, "policies", { [field]: value, ...(changed && cur.legalReviewedAt ? { legalReviewedAt: "" } : {}) }, `Policy text updated: ${field}`);
    await completeStepFromForm(db, ctx, form);
    refresh();
    return { message: changed && cur.legalReviewedAt ? "Saved. Legal review was reset because the text changed." : "Saved." };
  });
}

export async function savePolicies(_p: ActionState, form: FormData): Promise<ActionState> {
  const shape = Object.fromEntries(LEGAL_FIELDS.map((f) => [f, z.string().trim().max(20000).default("")])) as Record<(typeof LEGAL_FIELDS)[number], z.ZodDefault<z.ZodString>>;
  return runAction(z.object(shape), form, async (i) => {
    const ctx = await staffAction("settings.update");
    const db = await getDb();
    const cur = await getSetting(db, ctx.orgId, "policies");
    const changed = LEGAL_FIELDS.filter((f) => cur[f] !== i[f]);
    if (!changed.length) return { message: "No changes to save." };
    await patchSetting(db, ctx, "policies", { ...i, ...(cur.legalReviewedAt ? { legalReviewedAt: "" } : {}) }, `Legal & policy texts updated (${changed.join(", ")})`);
    refresh();
    return { message: cur.legalReviewedAt ? "Policies saved. The legal review sign-off was cleared because the text changed." : "Policies saved." };
  });
}

export async function markLegalReviewed(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ reviewer: zf.req("Reviewer name", 120), confirm: zf.bool() }), form, async ({ reviewer, confirm }) => {
    const ctx = await staffAction("settings.update");
    if (!confirm) throw badRequest("Confirm that a qualified reviewer approved these texts.", { confirm: "Required" });
    const db = await getDb();
    const value = `${new Date().toISOString().slice(0, 10)} — reviewed by ${reviewer}`;
    await patchSetting(db, ctx, "policies", { legalReviewedAt: value }, `Legal review marked complete by ${reviewer}`);
    await completeStepFromForm(db, ctx, form);
    refresh();
    return { message: "Legal review recorded." };
  });
}

export async function saveCancellationHours(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ cancellationHours: zf.int(0, 720) }), form, async ({ cancellationHours }) => {
    const ctx = await staffAction("settings.update");
    const db = await getDb();
    await patchSetting(db, ctx, "policies", { cancellationHours }, "Cancellation window updated");
    refresh();
    return { message: "Cancellation window saved." };
  });
}

export async function saveSequence(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ key: zf.req("Sequence", 40), prefix: z.string().trim().regex(/^[A-Za-z0-9-]{1,10}$/, "Letters, numbers and dashes (max 10)"), nextValue: zf.int(1, 99_999_999) }), form, async (i) => {
    const ctx = await staffAction("settings.update");
    const db = await getDb();
    await updateSequence(db, ctx, { key: i.key, prefix: i.prefix.toUpperCase(), nextValue: i.nextValue });
    refresh();
    return { message: "Numbering saved." };
  });
}

export async function saveFilmWarranty(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid(), warrantyLabel: zf.optStr(160), warrantyMonths: zf.optInt(), warrantyTerms: zf.optStr(4000) }), form, async (i) => {
    const ctx = await staffAction("settings.update");
    if (i.warrantyMonths !== null && (i.warrantyMonths < 0 || i.warrantyMonths > 600)) throw badRequest("Months must be between 0 and 600 (leave blank for lifetime).", { warrantyMonths: "0–600" });
    const db = await getDb();
    const [before] = await db.select().from(filmProducts).where(and(eq(filmProducts.id, i.id), eq(filmProducts.orgId, ctx.orgId))).limit(1);
    if (!before) throw notFound("Film");
    const patch = { warrantyLabel: i.warrantyLabel, warrantyMonths: i.warrantyMonths, warrantyTerms: i.warrantyTerms };
    await db.update(filmProducts).set(patch).where(eq(filmProducts.id, i.id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "film.warranty.update", entityType: "film_product", entityId: i.id, summary: `Warranty terms updated for ${before.name}`, before: { warrantyLabel: before.warrantyLabel, warrantyMonths: before.warrantyMonths, warrantyTerms: before.warrantyTerms }, after: patch });
    refresh();
    return { message: "Warranty terms saved." };
  });
}

/* ─────────────────────────────── Communication ─────────────────────────────── */

const notificationsSchema = z.object({
  reminderHoursBefore: zf.req("Reminder hours", 60),
  newLeadRoles: z.array(z.string().max(40)).optional().default([]),
  lowStockRoles: z.array(z.string().max(40)).optional().default([]),
  quietHoursStart: zTime(),
  quietHoursEnd: zTime(),
  inviteDelayHours: zf.int(0, 24 * 30),
  inviteChannel: z.enum(["sms", "email"]),
});

export async function saveNotifications(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(notificationsSchema, form, async (i) => {
    const ctx = await staffAction("settings.update");
    const hours = csvList(i.reminderHoursBefore).map(Number);
    if (!hours.length || hours.some((h) => !Number.isInteger(h) || h <= 0 || h > 336)) throw badRequest("Enter whole hours between 1 and 336, separated by commas.", { reminderHoursBefore: "e.g. 24, 2" });
    if (!i.newLeadRoles.length) throw badRequest("Choose at least one role to notify about new leads.", { newLeadRoles: "Required" });
    const db = await getDb();
    await db.transaction(async (tx) => {
      await patchSetting(tx, ctx, "notifications", { reminderHoursBefore: Array.from(new Set(hours)).sort((a, b) => b - a), newLeadRoles: i.newLeadRoles, lowStockRoles: i.lowStockRoles, quietHoursStart: i.quietHoursStart, quietHoursEnd: i.quietHoursEnd }, "Notification rules updated");
      await patchSetting(tx, ctx, "reviews", { inviteDelayHours: i.inviteDelayHours, inviteChannel: i.inviteChannel }, "Review invitation settings updated");
    });
    refresh();
    return { message: "Notification settings saved." };
  });
}

const marketingSchema = z.object({
  enforceQuietHours: zf.bool(),
  quietHoursStart: zTime(),
  quietHoursEnd: zTime(),
  requireApprovalNote: zf.bool(),
  approvalGuidance: z.string().trim().max(2000).default(""),
});

export async function saveMarketingPreferences(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(marketingSchema, form, async (i) => {
    const ctx = await staffAction("settings.update");
    const db = await getDb();
    await saveMarketingPrefs(db, ctx, i);
    refresh();
    revalidatePath("/admin/marketing", "layout");
    return { message: "Marketing preferences saved." };
  });
}

export async function saveAi(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ internalEnabled: zf.bool(), publicEnabled: zf.bool(), monthlyBudgetCents: zf.money() }), form, async (i) => {
    const ctx = await staffAction("settings.update");
    if (i.monthlyBudgetCents < 0) throw badRequest("Budget cannot be negative.", { monthlyBudgetCents: "Must be 0 or more" });
    const db = await getDb();
    await patchSetting(db, ctx, "ai", i, "AI assistant settings updated");
    refresh();
    return { message: "AI settings saved." };
  });
}

const analyticsSchema = z.object({
  gaMeasurementId: z.string().trim().toUpperCase().refine((v) => !v || /^G-[A-Z0-9]{4,}$/.test(v), "GA4 IDs look like G-XXXXXXX").default(""),
  gtmId: z.string().trim().toUpperCase().refine((v) => !v || /^GTM-[A-Z0-9]{4,}$/.test(v), "GTM IDs look like GTM-XXXXXX").default(""),
  metaPixelId: z.string().trim().refine((v) => !v || /^\d{6,20}$/.test(v), "Meta Pixel IDs are numeric").default(""),
  googleAdsConversionId: z.string().trim().toUpperCase().refine((v) => !v || /^AW-\d{6,}$/.test(v), "Google Ads IDs look like AW-123456789").default(""),
  searchConsoleVerification: s(200),
  requireConsent: zf.bool(),
});

export async function saveAnalytics(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(analyticsSchema, form, async (i) => {
    const ctx = await staffAction("settings.update");
    const db = await getDb();
    await patchSetting(db, ctx, "analytics", i, "Analytics settings updated");
    refresh();
    revalidatePath("/", "layout");
    return { message: "Analytics settings saved." };
  });
}

/* ─────────────────────────────── System ─────────────────────────────── */

export async function toggleFeatureFlag(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ key: zf.req("Flag", 60), enabled: zf.bool() }), form, async ({ key, enabled }) => {
    const ctx = await staffAction("settings.update");
    const db = await getDb();
    const [before] = await db.select().from(featureFlags).where(and(eq(featureFlags.orgId, ctx.orgId), eq(featureFlags.key, key))).limit(1);
    if (!before) throw notFound("Feature flag");
    await db.update(featureFlags).set({ enabled }).where(and(eq(featureFlags.orgId, ctx.orgId), eq(featureFlags.key, key)));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "feature_flag.update", entityType: "feature_flag", entityId: key, summary: `Feature “${key}” turned ${enabled ? "on" : "off"}`, before: { enabled: before.enabled }, after: { enabled } });
    refresh();
    revalidatePath("/", "layout");
    return { message: `${key} ${enabled ? "enabled" : "disabled"}.` };
  });
}

export async function testIntegrationAction(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ provider: zf.req("Provider", 40), _onboarding: z.string().optional() }), form, async ({ provider }) => {
    const ctx = await staffAction("settings.view");
    assertSensitive(ctx);
    const db = await getDb();
    const r = await testIntegration(db, ctx, provider);
    refresh();
    if (r.status === "error") return { ok: false, error: r.message };
    return { message: r.status === "connected" ? `Connected — ${r.message}` : `Not configured — ${r.message}` };
  });
}

export async function signOutEverywhere(): Promise<void> {
  const ctx = await staffAction();
  const db = await getDb();
  await db.update(users).set({ sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, ctx.userId));
  await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "auth.sign_out_all", entityType: "user", entityId: ctx.userId, summary: "Signed out of all sessions" });
  await destroySession();
  redirect("/login");
}

export async function setOnboardingStep(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ step: zf.req("Step", 40), done: zf.bool() }), form, async ({ step, done }) => {
    const ctx = await staffAction("settings.update");
    const db = await getDb();
    await markOnboardingStep(db, ctx, step, done);
    refresh();
    revalidatePath("/admin");
    return { message: done ? "Step marked complete." : "Step reopened." };
  });
}
