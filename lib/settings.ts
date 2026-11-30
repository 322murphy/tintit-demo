import { z } from "zod";
import { and, eq } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import { businessSettings } from "@/lib/db/schema";

/**
 * Centralized business configuration. Nothing company-specific is hardcoded
 * in pages; everything reads from here (DB rows merged over defaults).
 */

const url = z.string().trim().url().or(z.literal("")).default("");

export const settingsSchemas = {
  company: z.object({
    name: z.string().trim().min(1).default("TINT it"),
    legalName: z.string().trim().default(""),
    tagline: z.string().trim().default("Precision window tint for cars, homes and businesses."),
    phone: z.string().trim().default(""),
    smsPhone: z.string().trim().default(""),
    email: z.string().trim().email().or(z.literal("")).default(""),
    website: url,
    logoUrl: z.string().trim().default("/brand/tint-it-logo.png"),
    faviconUrl: z.string().trim().default("/icon.png"),
    social: z
      .object({ facebook: url, instagram: url, tiktok: url, youtube: url, x: url })
      .default({ facebook: "", instagram: "", tiktok: "", youtube: "", x: "" }),
    googleBusinessUrl: url,
    googleReviewUrl: url,
    serviceAreaSummary: z.string().trim().default(""),
    filmBrands: z.array(z.string()).default([]),
  }),
  branding: z.object({
    primary: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#F5C400"),
    secondary: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#0A0A0B"),
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#C9CCD1"),
    headingFont: z.enum(["barlow", "oswald", "inter"]).default("barlow"),
  }),
  regional: z.object({
    timezone: z.string().default("America/Chicago"),
    currency: z.string().length(3).default("USD"),
    locale: z.string().default("en-US"),
  }),
  pricing: z.object({
    depositType: z.enum(["percent", "fixed", "none"]).default("percent"),
    depositValue: z.number().int().min(0).default(2500),
    depositMinimumCents: z.number().int().min(0).default(5000),
    minimumOrderCents: z.number().int().min(0).default(9900),
    quoteValidityDays: z.number().int().min(1).max(365).default(30),
    requireDepositToBook: z.boolean().default(true),
    allowPayAtShop: z.boolean().default(false),
    showPricesPublicly: z.boolean().default(true),
  }),
  architectural: z.object({
    laborRateCents: z.number().int().min(0).default(6500),
    minutesPerSqft: z.number().min(0).default(2.5),
    removalMinutesPerSqft: z.number().min(0).default(2),
    wasteBps: z.number().int().min(0).max(5000).default(1500),
    trimAllowanceIn: z.number().min(0).default(1),
    overheadBps: z.number().int().min(0).default(1500),
    marginBps: z.number().int().min(0).max(8000).default(3500),
    minimumProjectCents: z.number().int().min(0).default(35000),
    travelPerMileCents: z.number().int().min(0).default(150),
    ladderFeeCents: z.number().int().min(0).default(2500),
    liftDayCents: z.number().int().min(0).default(45000),
    scaffoldDayCents: z.number().int().min(0).default(60000),
    removalMaterialPerSqftCents: z.number().int().min(0).default(50),
  }),
  policies: z.object({
    cancellationHours: z.number().int().min(0).default(24),
    cancellationPolicy: z.string().default(""),
    refundPolicy: z.string().default(""),
    warrantyPolicy: z.string().default(""),
    estimateTerms: z.string().default(""),
    bookingTerms: z.string().default(""),
    privacyPolicy: z.string().default(""),
    termsOfService: z.string().default(""),
    accessibilityStatement: z.string().default(""),
    aftercare: z.string().default(""),
    legalReviewedAt: z.string().default(""),
  }),
  notifications: z.object({
    reminderHoursBefore: z.array(z.number().int().positive()).default([24, 2]),
    newLeadRoles: z.array(z.string()).default(["owner", "manager", "sales"]),
    lowStockRoles: z.array(z.string()).default(["owner", "inventory_manager"]),
    quietHoursStart: z.string().default("20:00"),
    quietHoursEnd: z.string().default("08:00"),
  }),
  reviews: z.object({
    inviteDelayHours: z.number().int().min(0).default(24),
    inviteChannel: z.enum(["sms", "email"]).default("sms"),
  }),
  ai: z.object({
    internalEnabled: z.boolean().default(true),
    publicEnabled: z.boolean().default(true),
    monthlyBudgetCents: z.number().int().min(0).default(2000),
  }),
  analytics: z.object({
    gaMeasurementId: z.string().default(""),
    gtmId: z.string().default(""),
    metaPixelId: z.string().default(""),
    googleAdsConversionId: z.string().default(""),
    searchConsoleVerification: z.string().default(""),
    requireConsent: z.boolean().default(true),
  }),
  onboarding: z.object({
    completedSteps: z.array(z.string()).default([]),
  }),
} as const;

export type SettingsKey = keyof typeof settingsSchemas;
export type Settings = { [K in SettingsKey]: z.output<(typeof settingsSchemas)[K]> };

export function defaultSettings(): Settings {
  return Object.fromEntries(Object.entries(settingsSchemas).map(([k, s]) => [k, s.parse({})])) as Settings;
}

export async function getSettings(db: DbOrTx, orgId: string): Promise<Settings> {
  const rows = await db.select().from(businessSettings).where(eq(businessSettings.orgId, orgId));
  const out = defaultSettings();
  for (const row of rows) {
    const key = row.key as SettingsKey;
    const schema = settingsSchemas[key];
    if (!schema) continue;
    const parsed = schema.safeParse(row.value);
    if (parsed.success) (out as Record<string, unknown>)[key] = parsed.data;
  }
  return out;
}

export async function getSetting<K extends SettingsKey>(db: DbOrTx, orgId: string, key: K): Promise<Settings[K]> {
  const [row] = await db.select().from(businessSettings).where(and(eq(businessSettings.orgId, orgId), eq(businessSettings.key, key))).limit(1);
  const schema = settingsSchemas[key];
  const parsed = schema.safeParse(row?.value ?? {});
  return (parsed.success ? parsed.data : schema.parse({})) as Settings[K];
}

export async function writeSetting<K extends SettingsKey>(db: DbOrTx, orgId: string, key: K, value: unknown, userId?: string | null) {
  const parsed = settingsSchemas[key].parse(value);
  await db
    .insert(businessSettings)
    .values({ orgId, key, value: parsed, updatedBy: userId ?? null })
    .onConflictDoUpdate({ target: [businessSettings.orgId, businessSettings.key], set: { value: parsed, updatedAt: new Date(), updatedBy: userId ?? null } });
  return parsed as Settings[K];
}
