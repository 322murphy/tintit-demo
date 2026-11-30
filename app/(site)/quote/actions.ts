"use server";

import { z } from "zod";
import { getDb } from "@/lib/db";
import { clientIp } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { runAction, zf, type ActionState } from "@/lib/action";
import { errorMessage, AppError } from "@/lib/errors";
import { getPublicOrg } from "@/lib/services/core";
import { resolveVehicleClass } from "@/lib/services/catalog";
import { buildVars } from "@/lib/services/automation";
import { sendTemplate } from "@/lib/services/messaging";
import { createInstantQuote, createPropertyRequest, previewAutoQuote, type QuotePreview } from "@/lib/services/quote-flow";
import { bodyClassToVehicleClass } from "@/lib/integrations/vehicle-data";
import { COVERAGE_KEYS, type CoverageKey } from "@/lib/catalog/coverage";
import { kickJobs } from "@/lib/jobs-runner";

const coverageKey = z.enum(COVERAGE_KEYS as [CoverageKey, ...CoverageKey[]]);

const selectionSchema = z.object({
  vehicleClassId: z.string().uuid(),
  locationId: z.string().uuid(),
  coverage: z.array(coverageKey).max(10),
  removal: z.array(coverageKey).max(10),
  addonIds: z.array(z.string().uuid()).max(10),
  vlt: z.number().int().min(0).max(100).nullable(),
  discountCode: z.string().trim().max(40).nullable().optional(),
});

export async function previewQuote(raw: unknown): Promise<{ ok: true; preview: QuotePreview } | { ok: false; error: string }> {
  const parsed = selectionSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Some quote details are missing." };
  const rl = rateLimit(`quote-preview:${await clientIp()}`, 120, 60);
  if (!rl.ok) return { ok: false, error: "You're going fast! Please wait a moment and try again." };
  try {
    const db = await getDb();
    const org = await getPublicOrg(db);
    return { ok: true, preview: await previewAutoQuote(db, org.id, parsed.data) };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}

/** Suggests a vehicle class from shop overrides (make + model) or an NHTSA body class. */
export async function suggestVehicleClass(raw: unknown): Promise<string | null> {
  const parsed = z.object({ make: z.string().trim().min(1).max(60), model: z.string().trim().min(1).max(80), bodyClass: z.string().max(120).nullable().optional() }).safeParse(raw);
  if (!parsed.success) return null;
  if (!rateLimit(`quote-class:${await clientIp()}`, 60, 60).ok) return null;
  const db = await getDb();
  const org = await getPublicOrg(db);
  return resolveVehicleClass(db, org.id, parsed.data.make, parsed.data.model, bodyClassToVehicleClass(parsed.data.bodyClass));
}

const phone = z
  .string()
  .trim()
  .max(30)
  .refine((v) => v.replace(/\D/g, "").length >= 10, "Enter a 10-digit mobile number");

const contactSchema = {
  firstName: zf.req("First name", 80),
  lastName: zf.req("Last name", 80),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  phone,
  marketingEmail: zf.bool(),
  marketingSms: zf.bool(),
  company_website: z.string().optional(),
  attribution: z.string().max(3000).optional(),
};

function parseAttribution(raw: string | undefined) {
  const utm: Record<string, string> = {};
  let ref: string | null = null;
  try {
    const obj = JSON.parse(raw || "{}") as Record<string, unknown>;
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v !== "string") continue;
      if (k === "ref") ref = v.slice(0, 20);
      else if (/^(utm_[a-z]+|gclid|landing)$/.test(k)) utm[k] = v.slice(0, 120);
    }
  } catch {
    // ignore malformed attribution
  }
  return { utm, ref };
}

async function guard(prefix: string, honeypot: string | undefined) {
  if (honeypot) throw new AppError("We couldn't submit your request. Please call us instead.", "bad_request");
  const ip = await clientIp();
  const rl = rateLimit(`${prefix}:${ip}`, 6, 10 * 60);
  if (!rl.ok) throw new AppError(`Too many submissions. Please try again in ${Math.ceil((rl.retryAfterSec ?? 60) / 60)} minutes.`, "rate_limited");
  return ip;
}

const autoSchema = z.object({
  ...contactSchema,
  locationId: z.string().uuid("Choose a studio"),
  quote: z
    .string()
    .transform((s, ctx) => {
      try {
        return JSON.parse(s) as unknown;
      } catch {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Quote details are missing." });
        return z.NEVER;
      }
    })
    .pipe(
      z.object({
        year: z.number().int().min(1950).max(2100).nullable(),
        make: z.string().trim().min(1, "Make is required").max(60),
        model: z.string().trim().min(1, "Model is required").max(80),
        vin: z
          .string()
          .trim()
          .regex(/^[A-HJ-NPR-Z0-9]{17}$/i)
          .nullable()
          .or(z.literal("").transform(() => null)),
        filmId: z.string().uuid().nullable(),
        selection: selectionSchema.omit({ locationId: true }),
      }),
    ),
});

export async function submitAutomotiveQuote(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(autoSchema, form, async (input) => {
    const ip = await guard("quote", input.company_website);
    const { utm, ref } = parseAttribution(input.attribution);
    const db = await getDb();
    const org = await getPublicOrg(db);
    const res = await createInstantQuote(
      db,
      org.id,
      {
        contact: { firstName: input.firstName, lastName: input.lastName, email: input.email, phone: input.phone, marketingEmailOptIn: input.marketingEmail, marketingSmsOptIn: input.marketingSms },
        vehicle: { year: input.quote.year, make: input.quote.make, model: input.quote.model, vin: input.quote.vin },
        selection: { ...input.quote.selection, locationId: input.locationId },
        filmId: input.quote.filmId,
        utm,
        referralCode: ref,
      },
      { ip },
    );
    if (res.token) {
      try {
        const vars = await buildVars(db, org.id, { customerId: res.customerId, estimateId: res.estimateId });
        await sendTemplate(db, { orgId: org.id, customerId: res.customerId, channel: "email", templateKey: "estimate_sent", vars, category: "transactional" });
      } catch (err) {
        console.error("[quote] estimate email failed", err);
      }
    }
    kickJobs();
    return { data: { token: res.token, requiresReview: res.requiresReview } };
  });
}

const propertySchema = z.object({
  ...contactSchema,
  kind: z.enum(["residential", "commercial"]),
  companyName: zf.optStr(120),
  locationId: zf.optUuid(),
  line1: zf.req("Street address", 200),
  city: zf.optStr(80),
  state: zf.optStr(40),
  postalCode: zf.optStr(20),
  propertyType: zf.req("Property type", 60),
  windowCount: zf.req("Approximate number of windows", 40),
  areas: zf.optStr(500),
  goals: z.array(z.string().max(40)).max(10).optional(),
  notes: zf.optStr(2000),
  preferredDates: zf.optStr(300),
});

export async function submitPropertyRequest(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(propertySchema, form, async (input) => {
    if (input.kind === "commercial" && !input.companyName) throw new AppError("Enter the business name.", "bad_request", { companyName: "Business name is required" });
    const ip = await guard("property-request", input.company_website);
    const { utm, ref } = parseAttribution(input.attribution);
    const db = await getDb();
    const org = await getPublicOrg(db);
    await createPropertyRequest(
      db,
      org.id,
      {
        kind: input.kind,
        contact: { firstName: input.firstName, lastName: input.lastName, email: input.email, phone: input.phone, companyName: input.companyName, marketingEmailOptIn: input.marketingEmail, marketingSmsOptIn: input.marketingSms },
        locationId: input.locationId,
        address: { line1: input.line1, city: input.city, state: input.state, postalCode: input.postalCode },
        propertyType: input.propertyType,
        windowCount: input.windowCount,
        areas: input.areas,
        goals: input.goals ?? [],
        notes: input.notes,
        preferredDates: input.preferredDates,
        utm,
        referralCode: ref,
      },
      { ip },
    );
    kickJobs();
    return { message: "Request received." };
  });
}
