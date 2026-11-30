import "server-only";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db, DbOrTx } from "@/lib/db";
import {
  automationRuns,
  automations,
  appointments,
  backgroundJobs,
  businessSettings,
  coveragePrices,
  customers,
  domainEvents,
  estimates,
  integrationConfigs,
  invoices,
  jobs,
  leads,
  numberSequences,
  organizations,
  vehicles,
  warranties,
} from "@/lib/db/schema";
import { getSetting, getSettings, settingsSchemas, writeSetting, type Settings, type SettingsKey } from "@/lib/settings";
import { zodFieldErrors } from "@/lib/action";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { can, type Ctx } from "@/lib/auth/session";
import { paymentProvider, stripe } from "@/lib/integrations/payments";
import { emailConfigured } from "@/lib/integrations/email";
import { smsConfigured } from "@/lib/integrations/sms";
import { aiProvider } from "@/lib/integrations/ai";
import { zonedToUtc } from "@/lib/dates";
import { ONBOARDING_STEPS } from "@/components/settings/onboarding-steps";
import { audit, NUMBER_PREFIXES } from "./core";
import { evaluateConditions, processDueJobs } from "./automation";

export type Actor = { orgId: string; userId: string };

/* ─────────────────────────────── Form helpers ─────────────────────────────── */

/** Percent input ("8.25") → basis points (825). */
export const zPct = (max = 100) =>
  z
    .string()
    .trim()
    .regex(/^\d{1,3}(\.\d{1,2})?$/, "Enter a percentage like 8.25")
    .transform((v) => Math.round(Number(v) * 100))
    .refine((v) => v <= max * 100, `Must be ${max}% or less`);

export const zHex = () => z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Use a hex color like #F5C400");
export const zTime = () => z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour time like 08:00");
export const zUrlOrPath = () =>
  z
    .string()
    .trim()
    .max(500)
    .refine((v) => !v || v.startsWith("/") || /^https?:\/\//.test(v), "Use a path starting with / or a full https:// URL");

/** "2026-12-01T09:30" in a zone → UTC Date (null when blank). */
export function localInputToUtc(value: string | null | undefined, timeZone: string) {
  if (!value) return null;
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(value);
  if (!m) return null;
  return zonedToUtc(m[1], m[2], timeZone);
}

export function csvList(v: string | null | undefined) {
  return (v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/* ─────────────────────────────── Access ─────────────────────────────── */

export function isOwner(ctx: Ctx) {
  return ctx.roleKey === "owner" || ctx.permissions.includes("*");
}

/** Roles, integrations, security and data sections: owner/admin only. */
export function assertSensitive(ctx: Ctx) {
  if (!isOwner(ctx) && !can(ctx, "settings.approve")) throw forbidden("Only the business owner or an administrator can change this.");
}

export function assertOwner(ctx: Ctx) {
  if (!isOwner(ctx)) throw forbidden("Only the business owner can do this.");
}

/* ─────────────────────────────── Settings ─────────────────────────────── */

/** Merges a partial update into a settings section, validates it and audits before/after. */
export async function patchSetting<K extends SettingsKey>(db: DbOrTx, actor: Actor, key: K, patch: Partial<Settings[K]>, summary?: string) {
  const before = await getSetting(db, actor.orgId, key);
  const parsed = settingsSchemas[key].safeParse({ ...before, ...patch });
  if (!parsed.success) throw badRequest("Please fix the highlighted fields.", zodFieldErrors(parsed.error));
  const after = await writeSetting(db, actor.orgId, key, parsed.data, actor.userId);
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: `settings.${key}.update`, entityType: "setting", entityId: key, summary: summary ?? `Updated ${key} settings`, before, after });
  return after;
}

/** Marketing preferences live in business_settings under "marketing" (not part of the shared settings catalog). */
export const marketingPrefsSchema = z.object({
  enforceQuietHours: z.boolean().default(true),
  quietHoursStart: z.string().regex(/^\d{2}:\d{2}$/).default("20:00"),
  quietHoursEnd: z.string().regex(/^\d{2}:\d{2}$/).default("08:00"),
  requireApprovalNote: z.boolean().default(false),
  approvalGuidance: z.string().max(2000).default("Before approving, check the audience size, the offer terms and that the message identifies the business and how to opt out."),
});
export type MarketingPrefs = z.output<typeof marketingPrefsSchema>;

export async function getMarketingPrefs(db: DbOrTx, orgId: string): Promise<MarketingPrefs> {
  const [row] = await db.select().from(businessSettings).where(and(eq(businessSettings.orgId, orgId), eq(businessSettings.key, "marketing"))).limit(1);
  const parsed = marketingPrefsSchema.safeParse(row?.value ?? {});
  return parsed.success ? parsed.data : marketingPrefsSchema.parse({});
}

export async function saveMarketingPrefs(db: DbOrTx, actor: Actor, value: MarketingPrefs) {
  const before = await getMarketingPrefs(db, actor.orgId);
  const after = marketingPrefsSchema.parse(value);
  await db
    .insert(businessSettings)
    .values({ orgId: actor.orgId, key: "marketing", value: after, updatedBy: actor.userId })
    .onConflictDoUpdate({ target: [businessSettings.orgId, businessSettings.key], set: { value: after, updatedAt: new Date(), updatedBy: actor.userId } });
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "settings.marketing.update", entityType: "setting", entityId: "marketing", summary: "Updated marketing preferences", before, after });
  return after;
}

/** True when `now` falls inside a quiet-hours window expressed in local HH:mm (window may cross midnight). */
export function inQuietHours(now: Date, timeZone: string, start: string, end: string) {
  const local = new Intl.DateTimeFormat("en-US", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
  const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  const m = toMin(local);
  const a = toMin(start);
  const b = toMin(end);
  if (a === b) return false;
  return a < b ? m >= a && m < b : m >= a || m < b;
}

/* ─────────────────────────────── Onboarding ─────────────────────────────── */

export async function getOnboarding(db: DbOrTx, orgId: string) {
  const s = await getSetting(db, orgId, "onboarding");
  const completed = s.completedSteps.filter((k) => ONBOARDING_STEPS.some((x) => x.key === k));
  return { completed, total: ONBOARDING_STEPS.length, done: completed.length >= ONBOARDING_STEPS.length };
}

export async function markOnboardingStep(db: DbOrTx, actor: Actor, step: string, done = true) {
  if (!ONBOARDING_STEPS.some((s) => s.key === step)) return;
  const cur = await getSetting(db, actor.orgId, "onboarding");
  const set = new Set(cur.completedSteps);
  if (done) set.add(step);
  else set.delete(step);
  const completedSteps = ONBOARDING_STEPS.map((s) => s.key).filter((k) => set.has(k));
  if (completedSteps.length === cur.completedSteps.length && completedSteps.every((k) => cur.completedSteps.includes(k))) return;
  await writeSetting(db, actor.orgId, "onboarding", { completedSteps }, actor.userId);
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "onboarding.step", entityType: "setting", entityId: "onboarding", summary: `${done ? "Completed" : "Reopened"} setup step “${step}”`, before: cur, after: { completedSteps } });
  const allDone = completedSteps.length >= ONBOARDING_STEPS.length;
  await db.update(organizations).set({ onboardingCompletedAt: allDone ? new Date() : null }).where(eq(organizations.id, actor.orgId));
}

/** Forms rendered inside the onboarding wizard post `_onboarding=<step>`; saving them completes that step. */
export async function completeStepFromForm(db: DbOrTx, actor: Actor, form: FormData) {
  const step = form.get("_onboarding");
  if (typeof step === "string" && step) await markOnboardingStep(db, actor, step, true);
}

/* ─────────────────────────────── Number sequences ─────────────────────────────── */

export const SEQUENCE_LABELS: Record<string, string> = {
  estimate: "Estimates",
  invoice: "Invoices",
  job: "Jobs",
  purchase_order: "Purchase orders",
  warranty: "Warranties",
  claim: "Warranty claims",
  credit_note: "Credit notes",
};

export async function listSequences(db: DbOrTx, orgId: string) {
  const rows = await db.select().from(numberSequences).where(eq(numberSequences.orgId, orgId));
  return Object.keys(SEQUENCE_LABELS).map((key) => {
    const r = rows.find((x) => x.key === key);
    return { key, label: SEQUENCE_LABELS[key], prefix: r?.prefix ?? NUMBER_PREFIXES[key] ?? `${key.toUpperCase()}-`, nextValue: r?.nextValue ?? 1001, exists: Boolean(r) };
  });
}

export async function updateSequence(db: DbOrTx, actor: Actor, input: { key: string; prefix: string; nextValue: number }) {
  if (!SEQUENCE_LABELS[input.key]) throw badRequest("Unknown sequence.");
  const [cur] = await db.select().from(numberSequences).where(and(eq(numberSequences.orgId, actor.orgId), eq(numberSequences.key, input.key))).limit(1);
  const currentNext = cur?.nextValue ?? 1001;
  if (input.nextValue < currentNext) throw badRequest(`The next number can only increase (currently ${currentNext}).`, { nextValue: `Must be ${currentNext} or higher` });
  if (cur) await db.update(numberSequences).set({ prefix: input.prefix, nextValue: input.nextValue }).where(and(eq(numberSequences.orgId, actor.orgId), eq(numberSequences.key, input.key)));
  else await db.insert(numberSequences).values({ orgId: actor.orgId, key: input.key, prefix: input.prefix, nextValue: input.nextValue });
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "settings.numbering.update", entityType: "number_sequence", entityId: input.key, summary: `Numbering for ${SEQUENCE_LABELS[input.key]} → ${input.prefix}${input.nextValue}`, before: cur ?? null, after: input });
}

/* ─────────────────────────────── Coverage price grid ─────────────────────────────── */

export type GridRow = { coverageKey: string; enabled: boolean; priceCents: number; removalPriceCents: number; laborMinutes: number };

/** Upserts coverage_prices for one class and scope (null = all locations); disabled rows are removed. */
export async function saveCoverageGrid(db: Db, actor: Actor, input: { vehicleClassId: string; locationId: string | null; rows: GridRow[] }) {
  await db.transaction(async (tx) => {
    const scope = and(
      eq(coveragePrices.orgId, actor.orgId),
      eq(coveragePrices.vehicleClassId, input.vehicleClassId),
      input.locationId ? eq(coveragePrices.locationId, input.locationId) : isNull(coveragePrices.locationId),
    );
    const existing = await tx.select().from(coveragePrices).where(scope);
    for (const row of input.rows) {
      const ex = existing.find((e) => e.coverageKey === row.coverageKey);
      if (!row.enabled) {
        if (ex) await tx.delete(coveragePrices).where(eq(coveragePrices.id, ex.id));
        continue;
      }
      const values = { priceCents: row.priceCents, removalPriceCents: row.removalPriceCents, laborMinutes: row.laborMinutes };
      if (ex) await tx.update(coveragePrices).set(values).where(eq(coveragePrices.id, ex.id));
      else await tx.insert(coveragePrices).values({ orgId: actor.orgId, vehicleClassId: input.vehicleClassId, locationId: input.locationId, coverageKey: row.coverageKey, ...values });
    }
    await audit(tx, {
      orgId: actor.orgId,
      userId: actor.userId,
      action: "pricing.grid.update",
      entityType: "vehicle_class",
      entityId: input.vehicleClassId,
      summary: `Coverage prices updated (${input.locationId ? "location override" : "all locations"})`,
      before: existing.map(({ coverageKey, priceCents, removalPriceCents, laborMinutes }) => ({ coverageKey, priceCents, removalPriceCents, laborMinutes })),
      after: input.rows.filter((r) => r.enabled),
    });
  });
}

/* ─────────────────────────────── Integrations ─────────────────────────────── */

export type IntegrationMeta = {
  key: string;
  name: string;
  purpose: string;
  env: string[];
  required: string[];
  testable: boolean;
  note?: string;
};

export const INTEGRATIONS: IntegrationMeta[] = [
  { key: "stripe", name: "Stripe", purpose: "Hosted checkout for deposits and invoices, refunds and verified webhooks.", env: ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY"], required: ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"], testable: true },
  { key: "resend", name: "Resend (email)", purpose: "Transactional and marketing email delivery with delivery webhooks.", env: ["RESEND_API_KEY", "EMAIL_FROM", "RESEND_WEBHOOK_SECRET"], required: ["RESEND_API_KEY", "EMAIL_FROM"], testable: true },
  { key: "twilio", name: "Twilio (SMS)", purpose: "Reminders, confirmations and two-way texting with STOP handling.", env: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER"], required: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER"], testable: true },
  { key: "openai", name: "OpenAI", purpose: "Optional phrasing for assistant answers (facts always come from your data).", env: ["OPENAI_API_KEY", "OPENAI_MODEL", "AI_PROVIDER"], required: ["OPENAI_API_KEY"], testable: true },
  { key: "anthropic", name: "Anthropic", purpose: "Alternative assistant provider.", env: ["ANTHROPIC_API_KEY", "ANTHROPIC_MODEL", "AI_PROVIDER"], required: ["ANTHROPIC_API_KEY"], testable: true },
  { key: "google_analytics", name: "Google Analytics / Tag Manager", purpose: "Website measurement, loaded only after visitor consent when required.", env: ["NEXT_PUBLIC_GA_MEASUREMENT_ID", "NEXT_PUBLIC_GTM_ID"], required: [], testable: true, note: "IDs are set in Settings → Analytics. The test checks ID format only." },
  { key: "google_maps", name: "Google Maps embed", purpose: "Location maps on the website.", env: ["NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY"], required: ["NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY"], testable: false, note: "Embed keys are validated by Google when a map loads; without a key the site links to Google Maps instead." },
  { key: "quickbooks", name: "QuickBooks Online", purpose: "Accounting sync for invoices and payments.", env: ["QUICKBOOKS_CLIENT_ID", "QUICKBOOKS_CLIENT_SECRET"], required: ["QUICKBOOKS_CLIENT_ID", "QUICKBOOKS_CLIENT_SECRET"], testable: false, note: "Integration-ready: the OAuth connection flow is not part of this build. Use CSV exports for your accountant meanwhile." },
  { key: "google_calendar", name: "Google Calendar", purpose: "Mirror appointments to staff calendars.", env: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"], required: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"], testable: false, note: "Integration-ready: not connected in this build. The built-in calendar is the source of truth." },
  { key: "nhtsa_vpic", name: "NHTSA vPIC", purpose: "Vehicle make/model lookup and VIN decoding (public, no key).", env: [], required: [], testable: true },
];

/** Presence only — never returns or logs values. */
export function envPresent(name: string) {
  return Boolean(process.env[name]);
}

function stripeMode(): "live" | "sandbox" {
  return process.env.STRIPE_SECRET_KEY?.startsWith("sk_live_") ? "live" : "sandbox";
}

export async function integrationOverview(db: DbOrTx, orgId: string) {
  const rows = await db.select().from(integrationConfigs).where(eq(integrationConfigs.orgId, orgId));
  const analytics = await getSetting(db, orgId, "analytics");
  return INTEGRATIONS.map((meta) => {
    const row = rows.find((r) => r.provider === meta.key) ?? null;
    let configured = meta.required.every(envPresent);
    let mode = "—";
    if (meta.key === "stripe") mode = configured ? (stripeMode() === "live" ? "Live" : "Test") : paymentProvider() === "sandbox" ? "Demo sandbox (no real money)" : "Off";
    if (meta.key === "resend") configured = emailConfigured();
    if (meta.key === "twilio") configured = smsConfigured();
    if (meta.key === "openai" || meta.key === "anthropic") mode = aiProvider() === meta.key ? "Active provider" : configured ? "Standby" : "Off";
    if (meta.key === "google_analytics") configured = Boolean(analytics.gaMeasurementId || analytics.gtmId || envPresent("NEXT_PUBLIC_GA_MEASUREMENT_ID") || envPresent("NEXT_PUBLIC_GTM_ID"));
    if (meta.key === "nhtsa_vpic") configured = true;
    return { ...meta, configured, mode, envStatus: meta.env.map((name) => ({ name, present: envPresent(name) })), row };
  });
}

type Probe = { status: "connected" | "not_configured" | "error"; message: string; mode?: "sandbox" | "live" };

async function probe(db: DbOrTx, orgId: string, provider: string): Promise<Probe> {
  const timeout = AbortSignal.timeout(10_000);
  switch (provider) {
    case "stripe": {
      if (!process.env.STRIPE_SECRET_KEY) return { status: "not_configured", message: paymentProvider() === "sandbox" ? "Stripe keys are not set. The labeled demo sandbox is handling payments (no money moves)." : "STRIPE_SECRET_KEY is not set." };
      const bal = await stripe().balance.retrieve();
      return { status: "connected", message: `Balance endpoint reachable (${bal.livemode ? "live" : "test"} mode).`, mode: bal.livemode ? "live" : "sandbox" };
    }
    case "resend": {
      if (!emailConfigured()) return { status: "not_configured", message: "RESEND_API_KEY and EMAIL_FROM are required." };
      const res = await fetch("https://api.resend.com/domains", { headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` }, signal: timeout });
      if (!res.ok) return { status: "error", message: `Resend responded HTTP ${res.status}.` };
      const body = (await res.json().catch(() => ({}))) as { data?: { name: string; status: string }[] };
      const domains = body.data ?? [];
      return { status: "connected", message: `${domains.length} sending domain${domains.length === 1 ? "" : "s"}${domains.length ? ` (${domains.map((d) => `${d.name}: ${d.status}`).join(", ")})` : ""}.` };
    }
    case "twilio": {
      if (!smsConfigured()) return { status: "not_configured", message: "TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER are required." };
      const sid = process.env.TWILIO_ACCOUNT_SID!;
      const auth = Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64");
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}.json`, { headers: { Authorization: `Basic ${auth}` }, signal: timeout });
      if (!res.ok) return { status: "error", message: `Twilio responded HTTP ${res.status}.` };
      const body = (await res.json().catch(() => ({}))) as { status?: string; type?: string };
      return { status: body.status === "active" ? "connected" : "error", message: `Account status: ${body.status ?? "unknown"}${body.type ? ` (${body.type})` : ""}.`, mode: body.type === "Trial" ? "sandbox" : "live" };
    }
    case "openai": {
      if (!process.env.OPENAI_API_KEY) return { status: "not_configured", message: "OPENAI_API_KEY is not set." };
      const res = await fetch("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, signal: timeout });
      return res.ok ? { status: "connected", message: "Models endpoint reachable." } : { status: "error", message: `OpenAI responded HTTP ${res.status}.` };
    }
    case "anthropic": {
      if (!process.env.ANTHROPIC_API_KEY) return { status: "not_configured", message: "ANTHROPIC_API_KEY is not set." };
      const res = await fetch("https://api.anthropic.com/v1/models", { headers: { "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" }, signal: timeout });
      return res.ok ? { status: "connected", message: "Models endpoint reachable." } : { status: "error", message: `Anthropic responded HTTP ${res.status}.` };
    }
    case "google_analytics": {
      const a = await getSetting(db, orgId, "analytics");
      const ga = a.gaMeasurementId || process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || "";
      const gtm = a.gtmId || process.env.NEXT_PUBLIC_GTM_ID || "";
      if (!ga && !gtm) return { status: "not_configured", message: "No GA4 measurement ID or GTM container ID set." };
      const problems = [ga && !/^G-[A-Z0-9]{4,}$/.test(ga) ? "GA4 ID should look like G-XXXXXXX" : null, gtm && !/^GTM-[A-Z0-9]{4,}$/.test(gtm) ? "GTM ID should look like GTM-XXXXXX" : null].filter(Boolean);
      return problems.length ? { status: "error", message: problems.join("; ") } : { status: "connected", message: "ID format looks valid (format check only — confirm data arrives in Google Analytics)." };
    }
    case "nhtsa_vpic": {
      const res = await fetch("https://vpic.nhtsa.dot.gov/api/vehicles/GetAllMakes?format=json", { signal: timeout });
      if (!res.ok) return { status: "error", message: `NHTSA responded HTTP ${res.status}.` };
      const body = (await res.json().catch(() => ({}))) as { Count?: number };
      return { status: "connected", message: `${(body.Count ?? 0).toLocaleString()} makes available.` };
    }
    default:
      return { status: "not_configured", message: "This integration cannot be tested from here." };
  }
}

export async function testIntegration(db: DbOrTx, actor: Actor, provider: string) {
  const meta = INTEGRATIONS.find((i) => i.key === provider);
  if (!meta || !meta.testable) throw badRequest("This integration has no connection test.");
  let result: Probe;
  try {
    result = await probe(db, actor.orgId, provider);
  } catch (err) {
    result = { status: "error", message: err instanceof Error ? err.message.slice(0, 300) : "Connection failed." };
  }
  const now = new Date();
  const patch = { status: result.status, lastCheckedAt: now, lastError: result.status === "error" ? result.message : null, isEnabled: result.status === "connected", ...(result.mode ? { mode: result.mode } : {}) };
  await db
    .insert(integrationConfigs)
    .values({ orgId: actor.orgId, provider, ...patch })
    .onConflictDoUpdate({ target: [integrationConfigs.orgId, integrationConfigs.provider], set: patch });
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "integration.test", entityType: "integration", entityId: provider, summary: `${meta.name} connection test: ${result.status}`, after: { status: result.status, message: result.message } });
  return result;
}

/* ─────────────────────────────── Automations admin ─────────────────────────────── */

export async function queueCounts(db: DbOrTx, orgId: string) {
  const rows = await db
    .select({ status: backgroundJobs.status, n: sql<number>`count(*)::int` })
    .from(backgroundJobs)
    .where(eq(backgroundJobs.orgId, orgId))
    .groupBy(backgroundJobs.status);
  const out: Record<string, number> = { queued: 0, running: 0, succeeded: 0, failed: 0, cancelled: 0 };
  for (const r of rows) out[r.status] = r.n;
  const [{ due }] = await db
    .select({ due: sql<number>`count(*)::int` })
    .from(backgroundJobs)
    .where(and(eq(backgroundJobs.orgId, orgId), eq(backgroundJobs.status, "queued"), sql`${backgroundJobs.runAt} <= now()`));
  return { ...out, due };
}

/** Latest records for a customer, used as the payload of a test run. */
export async function samplePayloadFor(db: DbOrTx, orgId: string, customerId: string) {
  const [c] = await db.select().from(customers).where(and(eq(customers.id, customerId), eq(customers.orgId, orgId))).limit(1);
  if (!c) throw notFound("Customer");
  const latest = async <T extends { id: string }>(q: Promise<T[]>) => (await q)[0]?.id ?? undefined;
  const payload: Record<string, unknown> = {
    customerId: c.id,
    leadId: await latest(db.select({ id: leads.id }).from(leads).where(eq(leads.customerId, c.id)).orderBy(desc(leads.createdAt)).limit(1)),
    estimateId: await latest(db.select({ id: estimates.id }).from(estimates).where(eq(estimates.customerId, c.id)).orderBy(desc(estimates.createdAt)).limit(1)),
    jobId: await latest(db.select({ id: jobs.id }).from(jobs).where(eq(jobs.customerId, c.id)).orderBy(desc(jobs.createdAt)).limit(1)),
    appointmentId: await latest(db.select({ id: appointments.id }).from(appointments).where(eq(appointments.customerId, c.id)).orderBy(desc(appointments.startsAt)).limit(1)),
    invoiceId: await latest(db.select({ id: invoices.id }).from(invoices).where(eq(invoices.customerId, c.id)).orderBy(desc(invoices.createdAt)).limit(1)),
    vehicleId: await latest(db.select({ id: vehicles.id }).from(vehicles).where(eq(vehicles.customerId, c.id)).orderBy(desc(vehicles.createdAt)).limit(1)),
    warrantyId: await latest(db.select({ id: warranties.id }).from(warranties).where(eq(warranties.customerId, c.id)).orderBy(desc(warranties.createdAt)).limit(1)),
    source: "test_run",
  };
  for (const k of Object.keys(payload)) if (payload[k] === undefined) delete payload[k];
  return payload;
}

/**
 * Runs one automation against a customer's latest records. Unlike emitEvent,
 * only this automation is queued (other automations with the same trigger are
 * not started), delays are skipped, and messages are recorded as test_mode.
 */
export async function testRunAutomation(db: Db, actor: Actor, automationId: string, customerId: string) {
  const [auto] = await db.select().from(automations).where(and(eq(automations.id, automationId), eq(automations.orgId, actor.orgId))).limit(1);
  if (!auto) throw notFound("Automation");
  const payload = await samplePayloadFor(db, actor.orgId, customerId);
  const conditionsMatch = evaluateConditions(auto.conditions, payload);
  const run = await db.transaction(async (tx) => {
    const [event] = await tx
      .insert(domainEvents)
      .values({ orgId: actor.orgId, type: auto.triggerEvent, entityType: "automation_test", entityId: auto.id, payload: { ...payload, isTest: true }, actorId: actor.userId })
      .returning();
    const [r] = await tx
      .insert(automationRuns)
      .values({ orgId: actor.orgId, automationId: auto.id, eventId: event.id, entityKey: `customer:${customerId}`, stepsTotal: auto.steps.length, isTest: true, status: auto.steps.length ? "running" : "completed", finishedAt: auto.steps.length ? null : new Date() })
      .returning();
    for (const [i, step] of auto.steps.entries()) {
      await tx.insert(backgroundJobs).values({
        orgId: actor.orgId,
        type: "automation.step",
        payload: { automationId: auto.id, step: { ...step, delayMinutes: 0 }, eventPayload: payload, eventType: auto.triggerEvent, live: false },
        runAt: new Date(),
        automationRunId: r.id,
        stepIndex: i,
        idempotencyKey: `${r.id}:${i}`,
      });
    }
    await audit(tx, { orgId: actor.orgId, userId: actor.userId, action: "automation.test_run", entityType: "automation", entityId: auto.id, summary: `Test run of “${auto.name}”`, after: { customerId, conditionsMatch } });
    return r;
  });
  for (let i = 0; i < 4; i++) {
    const pending = await db.select({ id: backgroundJobs.id }).from(backgroundJobs).where(and(eq(backgroundJobs.automationRunId, run.id), eq(backgroundJobs.status, "queued"), sql`${backgroundJobs.runAt} <= now()`));
    if (!pending.length) break;
    await processDueJobs(db, 50);
  }
  return { runId: run.id, conditionsMatch };
}

export async function retryBackgroundJob(db: Db, actor: Actor, jobId: string) {
  const [j] = await db.select().from(backgroundJobs).where(and(eq(backgroundJobs.id, jobId), eq(backgroundJobs.orgId, actor.orgId))).limit(1);
  if (!j) throw notFound("Job");
  if (j.status !== "failed") throw badRequest("Only failed jobs can be retried.");
  await db.transaction(async (tx) => {
    await tx.update(backgroundJobs).set({ status: "queued", attempts: 0, runAt: new Date(), lastError: null, finishedAt: null, lockedAt: null }).where(eq(backgroundJobs.id, j.id));
    if (j.automationRunId) await tx.update(automationRuns).set({ status: "running", error: null, finishedAt: null }).where(and(eq(automationRuns.id, j.automationRunId), inArray(automationRuns.status, ["failed"])));
    await audit(tx, { orgId: actor.orgId, userId: actor.userId, action: "automation.job_retry", entityType: "background_job", entityId: j.id, summary: "Retried a failed automation step", before: { status: j.status, attempts: j.attempts, lastError: j.lastError } });
  });
}

export async function cancelBackgroundJob(db: Db, actor: Actor, jobId: string) {
  const [j] = await db.select().from(backgroundJobs).where(and(eq(backgroundJobs.id, jobId), eq(backgroundJobs.orgId, actor.orgId))).limit(1);
  if (!j) throw notFound("Job");
  if (j.status !== "queued") throw badRequest("Only queued jobs can be cancelled.");
  await db.transaction(async (tx) => {
    await tx.update(backgroundJobs).set({ status: "cancelled", finishedAt: new Date() }).where(and(eq(backgroundJobs.id, j.id), eq(backgroundJobs.status, "queued")));
    if (j.automationRunId) {
      const remaining = await tx
        .select({ id: backgroundJobs.id })
        .from(backgroundJobs)
        .where(and(eq(backgroundJobs.automationRunId, j.automationRunId), inArray(backgroundJobs.status, ["queued", "running"])));
      if (!remaining.length) await tx.update(automationRuns).set({ status: "cancelled", finishedAt: new Date(), error: "Remaining steps cancelled by staff" }).where(and(eq(automationRuns.id, j.automationRunId), eq(automationRuns.status, "running")));
    }
    await audit(tx, { orgId: actor.orgId, userId: actor.userId, action: "automation.job_cancel", entityType: "background_job", entityId: j.id, summary: "Cancelled a queued automation step" });
  });
}

export async function runJobsForRun(db: DbOrTx, runId: string) {
  return db.select().from(backgroundJobs).where(eq(backgroundJobs.automationRunId, runId)).orderBy(asc(backgroundJobs.stepIndex));
}

export async function allSettings(db: DbOrTx, orgId: string) {
  return getSettings(db, orgId);
}
