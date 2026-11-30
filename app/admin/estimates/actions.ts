"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, type DbOrTx } from "@/lib/db";
import { customers, estimates, leads, properties, vehicleClasses, vehicles } from "@/lib/db/schema";
import { staffAction, can, canAccessLocation, clientIp, type Ctx } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { audit, logActivity } from "@/lib/services/core";
import {
  acceptEstimate,
  createArchitecturalEstimate,
  createAutomotiveEstimate,
  createManualEstimate,
  declineEstimate,
  estimateLink,
  getEstimateFull,
  reviseEstimate,
  sendEstimate,
  type ManualOptionInput,
} from "@/lib/services/estimates";
import { loadAutoCatalog } from "@/lib/services/catalog";
import { priceAutomotive } from "@/lib/pricing/automotive";
import { COVERAGE_KEYS, type CoverageKey } from "@/lib/catalog/coverage";
import { kickJobs } from "@/lib/jobs-runner";
import { badRequest, conflict, errorMessage, forbidden, notFound } from "@/lib/errors";
import { formatCents } from "@/lib/money";

const COVERAGE_ENUM = z.enum(COVERAGE_KEYS as [CoverageKey, ...CoverageKey[]]);

async function loadCustomer(db: DbOrTx, ctx: Ctx, id: string) {
  const [c] = await db.select().from(customers).where(and(eq(customers.id, id), eq(customers.orgId, ctx.orgId))).limit(1);
  if (!c || c.deletedAt || c.mergedIntoId) throw notFound("Customer");
  if (!canAccessLocation(ctx, c.locationId)) throw forbidden();
  return c;
}

async function loadLead(db: DbOrTx, ctx: Ctx, id: string | null, customerId: string) {
  if (!id) return null;
  const [l] = await db.select().from(leads).where(and(eq(leads.id, id), eq(leads.orgId, ctx.orgId))).limit(1);
  if (!l) throw notFound("Lead");
  if (l.customerId && l.customerId !== customerId) throw badRequest("That lead belongs to a different customer.");
  return l;
}

async function loadEstimate(db: DbOrTx, ctx: Ctx, id: string) {
  const [e] = await db.select().from(estimates).where(and(eq(estimates.id, id), eq(estimates.orgId, ctx.orgId))).limit(1);
  if (!e) throw notFound("Estimate");
  if (!canAccessLocation(ctx, e.locationId)) throw forbidden();
  return e;
}

function assertLocation(ctx: Ctx, locationId: string) {
  if (!canAccessLocation(ctx, locationId)) throw forbidden("You can't create estimates for that location.");
}

/** Links a freshly created estimate to its lead so the pipeline shows value. */
async function attachToLead(db: DbOrTx, leadId: string | null | undefined, estimateId: string, totalCents: number) {
  if (!leadId) return;
  const [l] = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);
  if (!l || l.status !== "open") return;
  await db
    .update(leads)
    .set({ estimateId: l.estimateId ?? estimateId, valueCents: Math.max(l.valueCents, totalCents), stageKey: ["new", "contact_attempted", "contacted", "qualified", "site_inspection"].includes(l.stageKey) ? "estimate_needed" : l.stageKey, updatedAt: new Date() })
    .where(eq(leads.id, l.id));
}

/* ───────────────────────────── Live automotive preview ───────────────────────────── */

const previewSchema = z.object({
  customerId: z.string().uuid().nullable().optional(),
  vehicleClassId: z.string().uuid(),
  locationId: z.string().uuid(),
  filmIds: z.array(z.string().uuid()).max(10),
  coverage: z.array(COVERAGE_ENUM).default([]),
  removal: z.array(COVERAGE_ENUM).default([]),
  addonIds: z.array(z.string().uuid()).default([]),
  vlt: z.number().int().min(1).max(99).nullable().optional(),
  discountCode: z.string().trim().max(40).nullable().optional(),
});

export type PreviewOption = {
  filmId: string;
  name: string;
  ok: boolean;
  lines: { description: string; totalCents: number; kind: string }[];
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  depositCents: number;
  durationMin: number;
  reasons: string[];
  warnings: string[];
};

export async function previewAutomotive(raw: unknown): Promise<{ ok: boolean; error?: string; options: PreviewOption[]; fleetName?: string | null }> {
  try {
    const ctx = await staffAction("estimates.create");
    const input = previewSchema.parse(raw);
    if (!input.filmIds.length) return { ok: true, options: [] };
    const db = await getDb();
    const customer = input.customerId ? await loadCustomer(db, ctx, input.customerId) : null;
    const options: PreviewOption[] = [];
    let fleetName: string | null = null;
    for (const filmId of input.filmIds) {
      const cat = await loadAutoCatalog(db, ctx.orgId, { vehicleClassId: input.vehicleClassId, filmId, locationId: input.locationId, fleetAccountId: customer?.fleetAccountId, discountCode: input.discountCode });
      fleetName = cat.fleet?.name ?? null;
      const res = priceAutomotive({ coverage: input.coverage, removal: input.removal, vlt: input.vlt ?? null, addonIds: input.addonIds }, cat);
      options.push({
        filmId,
        name: cat.film.name,
        ok: res.ok,
        lines: res.lines.map((l) => ({ description: l.description, totalCents: l.totalCents, kind: l.kind })),
        subtotalCents: res.subtotalCents,
        discountCents: res.discountCents,
        taxCents: res.taxCents,
        totalCents: res.totalCents,
        depositCents: res.depositCents,
        durationMin: res.durationMin,
        reasons: res.manualReview.reasons,
        warnings: res.warnings,
      });
    }
    return { ok: true, options, fleetName };
  } catch (err) {
    return { ok: false, error: err instanceof z.ZodError ? "Choose a vehicle class, location and at least one film." : errorMessage(err), options: [] };
  }
}

/* ───────────────────────────── Create ───────────────────────────── */

const autoSchema = z.object({
  customerId: z.string().uuid("Choose a customer"),
  leadId: zf.optUuid(),
  vehicleId: zf.optUuid(),
  newYear: zf.optInt(),
  newMake: zf.optStr(60),
  newModel: zf.optStr(60),
  newColor: zf.optStr(40),
  vehicleClassId: z.string().uuid("Choose a vehicle class"),
  locationId: z.string().uuid("Choose a location"),
  coverage: z.array(COVERAGE_ENUM).optional().default([]),
  removal: z.array(COVERAGE_ENUM).optional().default([]),
  addonIds: z.array(zf.uuid()).optional().default([]),
  filmIds: z.array(zf.uuid(), { required_error: "Choose at least one film" }).min(1, "Choose at least one film"),
  recommendedFilmId: zf.optUuid(),
  vlt: zf.optInt(),
  discountCode: zf.optStr(40),
  notesCustomer: zf.optStr(2000),
  notesInternal: zf.optStr(2000),
});

export async function createAutomotiveEstimateAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(autoSchema, form, async (input) => {
    const ctx = await staffAction("estimates.create");
    assertLocation(ctx, input.locationId);
    if (!input.coverage.length && !input.removal.length && !input.addonIds.length) throw badRequest("Select at least one window, removal or add-on.", { coverage: "Select at least one" });
    const db = await getDb();
    const customer = await loadCustomer(db, ctx, input.customerId);
    const lead = await loadLead(db, ctx, input.leadId, customer.id);
    const [cls] = await db.select().from(vehicleClasses).where(and(eq(vehicleClasses.id, input.vehicleClassId), eq(vehicleClasses.orgId, ctx.orgId))).limit(1);
    if (!cls) throw badRequest("Choose a vehicle class.", { vehicleClassId: "Unknown class" });
    const result = await db.transaction(async (tx) => {
      let vehicle: typeof vehicles.$inferSelect | undefined;
      if (input.vehicleId) {
        [vehicle] = await tx.select().from(vehicles).where(and(eq(vehicles.id, input.vehicleId), eq(vehicles.orgId, ctx.orgId))).limit(1);
        if (!vehicle) throw notFound("Vehicle");
        if (vehicle.customerId !== customer.id && !(customer.fleetAccountId && vehicle.fleetAccountId === customer.fleetAccountId)) throw badRequest("That vehicle belongs to another customer.", { vehicleId: "Not this customer's vehicle" });
        if (!vehicle.vehicleClassId) await tx.update(vehicles).set({ vehicleClassId: cls.id }).where(eq(vehicles.id, vehicle.id));
      } else {
        if (!input.newMake || !input.newModel) {
          const fe: Record<string, string> = {};
          if (!input.newMake) fe.newMake = "Make is required";
          if (!input.newModel) fe.newModel = "Model is required";
          throw badRequest("Choose a vehicle or enter the make and model.", fe);
        }
        [vehicle] = await tx
          .insert(vehicles)
          .values({ orgId: ctx.orgId, customerId: customer.id, fleetAccountId: customer.fleetAccountId, year: input.newYear, make: input.newMake, model: input.newModel, color: input.newColor, vehicleClassId: cls.id })
          .returning();
        await logActivity(tx, { orgId: ctx.orgId, type: "vehicle.added", summary: `Vehicle added: ${[input.newYear, input.newMake, input.newModel].filter(Boolean).join(" ")}`, customerId: customer.id, userId: ctx.userId });
      }
      const created = await createAutomotiveEstimate(tx, { orgId: ctx.orgId, userId: ctx.userId }, {
        customerId: customer.id,
        vehicleId: vehicle.id,
        leadId: lead?.id ?? null,
        locationId: input.locationId,
        vehicleClassId: cls.id,
        filmIds: input.filmIds,
        recommendedFilmId: input.recommendedFilmId,
        quote: { coverage: input.coverage, removal: input.removal, vlt: input.vlt, addonIds: input.addonIds },
        discountCode: input.discountCode,
        fleetAccountId: customer.fleetAccountId ?? vehicle.fleetAccountId,
        source: "staff",
        notesCustomer: input.notesCustomer,
        notesInternal: input.notesInternal,
      });
      await attachToLead(tx, lead?.id, created.estimate.id, created.estimate.totalCents);
      return created;
    });
    revalidatePath("/admin/estimates");
    return {
      message: result.requiresReview ? `Estimate ${result.estimate.number} saved — needs review before sending.` : `Estimate ${result.estimate.number} created.`,
      data: { id: result.estimate.id },
    };
  });
}

const archSchema = z.object({
  customerId: z.string().uuid("Choose a customer"),
  propertyId: z.string().uuid("Choose a property"),
  locationId: z.string().uuid("Choose a location"),
  leadId: zf.optUuid(),
  filmIds: z.array(zf.uuid(), { required_error: "Choose at least one film" }).min(1, "Choose at least one film"),
  recommendedFilmId: zf.optUuid(),
  travelMiles: z.coerce.number().min(0, "Miles can't be negative").max(500, "500 miles max"),
  notesCustomer: zf.optStr(2000),
});

export async function createArchitecturalProposal(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(archSchema, form, async (input) => {
    const ctx = await staffAction("estimates.create");
    assertLocation(ctx, input.locationId);
    const db = await getDb();
    const customer = await loadCustomer(db, ctx, input.customerId);
    const lead = await loadLead(db, ctx, input.leadId, customer.id);
    const [prop] = await db.select().from(properties).where(and(eq(properties.id, input.propertyId), eq(properties.orgId, ctx.orgId))).limit(1);
    if (!prop || prop.customerId !== customer.id) throw badRequest("Choose one of this customer's properties.", { propertyId: "Not this customer's property" });
    const result = await db.transaction(async (tx) => {
      const r = await createArchitecturalEstimate(tx, { orgId: ctx.orgId, userId: ctx.userId }, { customerId: customer.id, propertyId: prop.id, locationId: input.locationId, leadId: lead?.id ?? null, filmIds: input.filmIds, recommendedFilmId: input.recommendedFilmId, travelMiles: input.travelMiles, notesCustomer: input.notesCustomer });
      await attachToLead(tx, lead?.id, r.estimate.id, r.estimate.totalCents);
      return r;
    });
    revalidatePath("/admin/estimates");
    revalidatePath(`/admin/properties/${prop.id}`);
    return { message: `Proposal ${result.estimate.number} created${result.review.required ? " — flagged for review" : ""}.`, data: { id: result.estimate.id } };
  });
}

const manualItemSchema = z.object({
  description: z.string().trim().min(1, "Describe every line item").max(300),
  quantity: z.number({ invalid_type_error: "Enter a quantity" }).positive("Quantities must be greater than 0").max(100_000),
  unitPriceCents: z.number({ invalid_type_error: "Enter a valid price" }).int().min(0, "Prices can't be negative — use the option discount").max(100_000_000),
  taxable: z.boolean(),
});
const manualOptionSchema = z.object({
  name: z.string().trim().min(1, "Name every option").max(120),
  description: z.string().trim().max(1000).nullable().optional(),
  isRecommended: z.boolean().optional(),
  discountCents: z.number({ invalid_type_error: "Enter a valid discount" }).int().min(0, "Discount can't be negative").max(100_000_000).default(0),
  items: z.array(manualItemSchema).min(1, "Each option needs at least one line item").max(100),
});
const optionsJson = z
  .string({ required_error: "Add at least one option" })
  .transform((s, c) => {
    try {
      return JSON.parse(s) as unknown;
    } catch {
      c.addIssue({ code: z.ZodIssueCode.custom, message: "Line items could not be read." });
      return z.NEVER;
    }
  })
  .pipe(z.array(manualOptionSchema).min(1, "Add at least one option").max(6, "Up to 6 options"));

function toManual(opts: z.output<typeof optionsJson>): ManualOptionInput[] {
  return opts.map((o) => ({ name: o.name, description: o.description ?? null, isRecommended: Boolean(o.isRecommended), discountCents: o.discountCents, items: o.items }));
}

function optionError(err: z.ZodError) {
  return err.issues[0]?.message ?? "Check the line items.";
}

const manualSchema = z.object({
  customerId: z.string().uuid("Choose a customer"),
  locationId: z.string().uuid("Choose a location"),
  title: zf.req("Title", 200),
  vehicleId: zf.optUuid(),
  propertyId: zf.optUuid(),
  leadId: zf.optUuid(),
  options: z.string(),
  notesCustomer: zf.optStr(2000),
  notesInternal: zf.optStr(2000),
});

export async function createManualEstimateAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(manualSchema, form, async (input) => {
    const ctx = await staffAction("estimates.create");
    assertLocation(ctx, input.locationId);
    const parsed = optionsJson.safeParse(input.options);
    if (!parsed.success) throw badRequest(optionError(parsed.error), { options: optionError(parsed.error) });
    const db = await getDb();
    const customer = await loadCustomer(db, ctx, input.customerId);
    const lead = await loadLead(db, ctx, input.leadId, customer.id);
    if (input.vehicleId) {
      const [v] = await db.select({ c: vehicles.customerId }).from(vehicles).where(and(eq(vehicles.id, input.vehicleId), eq(vehicles.orgId, ctx.orgId))).limit(1);
      if (!v || v.c !== customer.id) throw badRequest("Choose one of this customer's vehicles.", { vehicleId: "Invalid vehicle" });
    }
    if (input.propertyId) {
      const [p] = await db.select({ c: properties.customerId }).from(properties).where(and(eq(properties.id, input.propertyId), eq(properties.orgId, ctx.orgId))).limit(1);
      if (!p || p.c !== customer.id) throw badRequest("Choose one of this customer's properties.", { propertyId: "Invalid property" });
    }
    const result = await db.transaction(async (tx) => {
      const r = await createManualEstimate(tx, { orgId: ctx.orgId, userId: ctx.userId }, { customerId: customer.id, locationId: input.locationId, title: input.title, vehicleId: input.vehicleId, propertyId: input.propertyId, leadId: lead?.id ?? null, fleetAccountId: customer.fleetAccountId, options: toManual(parsed.data), notesCustomer: input.notesCustomer, notesInternal: input.notesInternal });
      await logActivity(tx, { orgId: ctx.orgId, type: "estimate.created", summary: `Estimate ${r.estimate.number} created (manual)`, customerId: customer.id, leadId: lead?.id, estimateId: r.estimate.id, userId: ctx.userId });
      await attachToLead(tx, lead?.id, r.estimate.id, r.estimate.totalCents);
      return r;
    });
    revalidatePath("/admin/estimates");
    return { message: `Estimate ${result.estimate.number} created.`, data: { id: result.estimate.id } };
  });
}

/* ───────────────────────────── Lifecycle ───────────────────────────── */

export async function sendEstimateAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid(), channels: z.array(z.enum(["email", "sms"]), { required_error: "Choose email and/or SMS" }).min(1, "Choose email and/or SMS") }), form, async ({ id, channels }) => {
    const ctx = await staffAction("estimates.update");
    const db = await getDb();
    const est = await loadEstimate(db, ctx, id);
    const res = await sendEstimate(db, { orgId: ctx.orgId, userId: ctx.userId }, est.id, Array.from(new Set(channels)));
    kickJobs();
    revalidatePath(`/admin/estimates/${est.id}`);
    revalidatePath("/admin/estimates");
    const delivered = res.results.filter((r) => r.status === "sent" || r.status === "delivered" || r.status === "queued").length;
    return { message: delivered ? `Estimate ${est.number} sent.` : `Estimate ${est.number} marked as sent — see delivery details below.`, data: { results: res.results, link: res.link } };
  });
}

export async function generateEstimateLink(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("estimates.view");
    const db = await getDb();
    const est = await loadEstimate(db, ctx, id);
    const link = await estimateLink(db, ctx.orgId, est.id, est.customerId);
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "estimate.link", entityType: "estimate", entityId: est.id, summary: `Customer link generated for ${est.number}` });
    return { message: "Link ready — valid for 45 days.", data: { link } };
  });
}

const reviseSchema = z.object({ id: zf.uuid(), reason: zf.req("Reason for revision", 500), options: z.string() });

export async function reviseEstimateAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(reviseSchema, form, async (input) => {
    const ctx = await staffAction("estimates.update");
    const parsed = optionsJson.safeParse(input.options);
    if (!parsed.success) throw badRequest(optionError(parsed.error), { options: optionError(parsed.error) });
    const db = await getDb();
    const est = await loadEstimate(db, ctx, input.id);
    if (["accepted", "converted"].includes(est.status)) throw conflict("Accepted estimates are locked. Create a change order on the job instead.");
    const current = await getEstimateFull(db, ctx.orgId, est.id);
    const oldPrice = new Map<string, number>();
    const oldDiscount = new Map<string, number>();
    for (const o of current.options) {
      oldDiscount.set(o.name.trim().toLowerCase(), -o.items.filter((i) => i.totalCents < 0).reduce((s, i) => s + i.totalCents, 0));
      for (const i of o.items) {
        if (i.totalCents < 0) continue;
        const k = i.description.trim().toLowerCase();
        oldPrice.set(k, Math.max(oldPrice.get(k) ?? 0, i.unitPriceCents));
      }
    }
    const lowered: string[] = [];
    for (const o of parsed.data) {
      for (const i of o.items) {
        const prev = oldPrice.get(i.description.trim().toLowerCase());
        if (prev !== undefined && i.unitPriceCents < prev) lowered.push(`${i.description}: ${formatCents(prev)} → ${formatCents(i.unitPriceCents)}`);
      }
      const prevDisc = oldDiscount.get(o.name.trim().toLowerCase()) ?? 0;
      if (o.discountCents > prevDisc) lowered.push(`${o.name} discount: ${formatCents(prevDisc)} → ${formatCents(o.discountCents)}`);
    }
    if (lowered.length && !can(ctx, "estimates.approve")) {
      throw forbidden(`Lowering prices needs manager approval (estimates.approve): ${lowered.slice(0, 3).join("; ")}${lowered.length > 3 ? "…" : ""}`);
    }
    const version = await db.transaction(async (tx) => {
      const v = await reviseEstimate(tx, { orgId: ctx.orgId, userId: ctx.userId }, est.id, toManual(parsed.data), input.reason);
      if (lowered.length) {
        await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: "estimate.price_override", entityType: "estimate", entityId: est.id, summary: `Price reductions approved on ${est.number} v${v}`, reason: input.reason, after: { lowered } });
      }
      return v;
    });
    revalidatePath(`/admin/estimates/${est.id}`);
    return { message: `Saved as version ${version}. Send it again so the customer sees the update.`, data: { version } };
  });
}

const acceptSchema = z.object({ id: zf.uuid(), optionId: z.string().uuid("Choose the option the customer approved"), signerName: zf.req("Customer name", 120), signerEmail: zf.email(), confirm: zf.bool() });

export async function acceptOnBehalf(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(acceptSchema, form, async (input) => {
    const ctx = await staffAction("estimates.update");
    if (!input.confirm) throw badRequest("Confirm the customer approved this option.", { confirm: "Required" });
    const db = await getDb();
    const est = await loadEstimate(db, ctx, input.id);
    const ip = await clientIp();
    const res = await db.transaction(async (tx) => {
      const r = await acceptEstimate(tx, ctx.orgId, { estimateId: est.id, optionId: input.optionId, signerName: input.signerName, signerEmail: input.signerEmail, signatureKind: "typed", signatureData: input.signerName, ip, userAgent: `staff:${ctx.name}`, acceptedByStaffId: ctx.userId });
      if (!r.alreadyAccepted) await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: "estimate.accept_on_behalf", entityType: "estimate", entityId: est.id, summary: `${est.number} accepted on behalf of ${input.signerName}`, ip });
      return r;
    });
    kickJobs();
    revalidatePath(`/admin/estimates/${est.id}`);
    revalidatePath("/admin/estimates");
    return { message: res.alreadyAccepted ? "This estimate was already accepted." : `Accepted. Job created${res.depositInvoiceId ? " and a deposit invoice raised" : ""}.`, data: { jobId: res.jobId, depositInvoiceId: res.depositInvoiceId } };
  });
}

export async function declineEstimateAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid(), reason: zf.req("Reason", 500) }), form, async ({ id, reason }) => {
    const ctx = await staffAction("estimates.update");
    const db = await getDb();
    const est = await loadEstimate(db, ctx, id);
    await db.transaction(async (tx) => {
      await declineEstimate(tx, ctx.orgId, est.id, reason, ctx.userId);
      await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: "estimate.decline", entityType: "estimate", entityId: est.id, summary: `${est.number} marked declined`, reason });
    });
    kickJobs();
    revalidatePath(`/admin/estimates/${est.id}`);
    revalidatePath("/admin/estimates");
    return { message: "Estimate marked as declined." };
  });
}