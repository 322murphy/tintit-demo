"use server";

import { revalidatePath } from "next/cache";
import { and, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { discounts, filmManufacturers, filmProducts, packages, serviceCategories, services, vehicleClasses, vehicleClassOverrides } from "@/lib/db/schema";
import { can, canAccessLocation, staffAction } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { audit } from "@/lib/services/core";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { slugify } from "@/lib/utils";
import { COVERAGE_KEYS } from "@/lib/catalog/coverage";
import { completeStepFromForm, csvList, saveCoverageGrid, zPct, type GridRow } from "@/lib/services/settings-admin";

function refresh() {
  revalidatePath("/admin/settings", "layout");
  revalidatePath("/admin/onboarding", "layout");
  revalidatePath("/admin/marketing", "layout");
}

/* ─────────────────────────────── Services ─────────────────────────────── */

const serviceSchema = z.object({
  id: zf.optUuid(),
  name: zf.req("Name", 120),
  slug: z.string().trim().max(80).default(""),
  categoryId: zf.uuid(),
  shortDescription: zf.optStr(300),
  description: zf.optStr(4000),
  pricingMode: z.enum(["automotive", "architectural", "flat", "quote"]),
  flatPrice: zf.money(),
  durationMin: zf.int(5, 24 * 60),
  taxable: zf.bool(),
  showOnWebsite: zf.bool(),
  isEnabled: zf.bool(),
  requiredSkill: zf.optStr(40),
  position: zf.int(0, 999),
});

export async function saveService(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(serviceSchema, form, async (i) => {
    const ctx = await staffAction("settings.update");
    if (i.pricingMode === "flat" && i.flatPrice <= 0) throw badRequest("Flat-priced services need a price.", { flatPrice: "Enter a price" });
    const db = await getDb();
    const [cat] = await db.select().from(serviceCategories).where(and(eq(serviceCategories.id, i.categoryId), eq(serviceCategories.orgId, ctx.orgId))).limit(1);
    if (!cat) throw badRequest("Choose a category.", { categoryId: "Required" });
    const slug = slugify(i.slug || i.name);
    const [dupe] = await db.select({ id: services.id }).from(services).where(and(eq(services.orgId, ctx.orgId), eq(services.slug, slug), i.id ? ne(services.id, i.id) : undefined)).limit(1);
    if (dupe) throw badRequest("Another service already uses that slug.", { slug: "Already in use" });
    const values = { name: i.name, slug, categoryId: i.categoryId, shortDescription: i.shortDescription, description: i.description, pricingMode: i.pricingMode, flatPriceCents: i.pricingMode === "flat" ? i.flatPrice : 0, durationMin: i.durationMin, taxable: i.taxable, showOnWebsite: i.showOnWebsite, isEnabled: i.isEnabled, requiredSkill: i.requiredSkill?.toLowerCase() ?? null, position: i.position };
    if (i.id) {
      const [before] = await db.select().from(services).where(and(eq(services.id, i.id), eq(services.orgId, ctx.orgId))).limit(1);
      if (!before) throw notFound("Service");
      await db.update(services).set(values).where(eq(services.id, i.id));
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "service.update", entityType: "service", entityId: i.id, summary: `Service “${i.name}” updated`, before, after: values });
    } else {
      const [created] = await db.insert(services).values({ orgId: ctx.orgId, ...values }).returning();
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "service.create", entityType: "service", entityId: created.id, summary: `Service “${i.name}” added`, after: values });
    }
    refresh();
    revalidatePath("/", "layout");
    return { message: "Service saved." };
  });
}

/** Bulk enable / show-on-website toggles (one form for the whole list). */
export async function saveServiceToggles(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ ids: z.array(zf.uuid()).default([]) }), form, async ({ ids }) => {
    const ctx = await staffAction("settings.update");
    const db = await getDb();
    const rows = await db.select().from(services).where(eq(services.orgId, ctx.orgId));
    const changes: { id: string; name: string; isEnabled: boolean; showOnWebsite: boolean }[] = [];
    await db.transaction(async (tx) => {
      for (const id of ids) {
        const row = rows.find((r) => r.id === id);
        if (!row) continue;
        const isEnabled = form.get(`enabled_${id}`) === "on";
        const showOnWebsite = form.get(`web_${id}`) === "on";
        if (row.isEnabled === isEnabled && row.showOnWebsite === showOnWebsite) continue;
        await tx.update(services).set({ isEnabled, showOnWebsite }).where(eq(services.id, id));
        changes.push({ id, name: row.name, isEnabled, showOnWebsite });
      }
      if (changes.length) await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: "service.bulk_toggle", entityType: "service", summary: `Updated availability for ${changes.length} service(s)`, after: changes });
      await completeStepFromForm(tx, ctx, form);
    });
    refresh();
    revalidatePath("/", "layout");
    return { message: changes.length ? `Saved ${changes.length} change${changes.length === 1 ? "" : "s"}.` : "No changes." };
  });
}

export async function saveServiceCategory(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.optUuid(), name: zf.req("Name", 80), position: zf.int(0, 99), isEnabled: zf.bool() }), form, async (i) => {
    const ctx = await staffAction("settings.update");
    const db = await getDb();
    if (i.id) {
      const [before] = await db.select().from(serviceCategories).where(and(eq(serviceCategories.id, i.id), eq(serviceCategories.orgId, ctx.orgId))).limit(1);
      if (!before) throw notFound("Category");
      await db.update(serviceCategories).set({ name: i.name, position: i.position, isEnabled: i.isEnabled }).where(eq(serviceCategories.id, i.id));
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "service_category.update", entityType: "service_category", entityId: i.id, summary: `Category “${i.name}” updated`, before, after: i });
    } else {
      const key = slugify(i.name).replace(/-/g, "_");
      const [created] = await db.insert(serviceCategories).values({ orgId: ctx.orgId, key, name: i.name, position: i.position, isEnabled: i.isEnabled }).returning();
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "service_category.create", entityType: "service_category", entityId: created.id, summary: `Category “${i.name}” added` });
    }
    refresh();
    return { message: "Category saved." };
  });
}

/* ─────────────────────────────── Films ─────────────────────────────── */

const TECH = ["dyed", "carbon", "ceramic", "ir_ceramic", "solar", "security", "decorative", "privacy", "anti_graffiti", "ppf"] as const;
const optPct = () =>
  z
    .string()
    .trim()
    .regex(/^(\d{1,3}(\.\d{1,2})?)?$/, "0–100")
    .transform((v) => (v === "" ? null : Number(v)))
    .refine((v) => v === null || (v >= 0 && v <= 100), "0–100")
    .default("");

const filmSchema = z.object({
  id: zf.optUuid(),
  manufacturerId: zf.optUuid(),
  brand: zf.optStr(80),
  series: zf.optStr(80),
  name: zf.req("Name", 120),
  technology: z.enum(TECH),
  application: z.enum(["automotive", "architectural", "both"]),
  tier: z.enum(["", "good", "better", "best"]).default(""),
  vltOptions: z.string().trim().max(200).default(""),
  rollWidthsIn: z.string().trim().max(200).default(""),
  rollLengthFt: zf.optInt(),
  costPerLinearFt: zf.money(),
  priceAdjust: zPct(500),
  pricePerSqft: zf.money(),
  warrantyLabel: zf.optStr(160),
  warrantyMonths: zf.optInt(),
  warrantyTerms: zf.optStr(4000),
  installNotes: zf.optStr(4000),
  specSheetUrl: z.string().trim().max(500).refine((v) => !v || /^https?:\/\//.test(v), "Use a full https:// URL").default(""),
  sku: zf.optStr(60),
  barcode: zf.optStr(60),
  description: zf.optStr(2000),
  isActive: zf.bool(),
  position: zf.int(0, 999),
  uvRejectionPct: optPct(),
  irRejectionPct: optPct(),
  tserPct: optPct(),
  glareReductionPct: optPct(),
  vlrPct: optPct(),
  specSource: z.string().trim().max(500).refine((v) => !v || /^https?:\/\//.test(v), "Use the manufacturer's https:// spec sheet URL").default(""),
  specVerified: zf.bool(),
});

function numList(v: string, label: string, field: string, max: number) {
  const parts = csvList(v);
  const nums = parts.map(Number);
  if (nums.some((n) => !Number.isFinite(n) || n <= 0 || n > max)) throw badRequest(`${label}: enter numbers separated by commas.`, { [field]: `Numbers 1–${max}, comma separated` });
  return Array.from(new Set(nums)).sort((a, b) => a - b);
}

export async function saveFilm(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(filmSchema, form, async (i) => {
    const ctx = await staffAction("settings.update");
    if (i.specVerified && !i.specSource) throw badRequest("A spec can only be marked verified when its source URL is provided.", { specSource: "Required to verify", specVerified: "Add the source URL first" });
    const specs = { uvRejectionPct: i.uvRejectionPct, irRejectionPct: i.irRejectionPct, tserPct: i.tserPct, glareReductionPct: i.glareReductionPct, vlrPct: i.vlrPct };
    if (i.specVerified && Object.values(specs).every((v) => v === null)) throw badRequest("Enter at least one spec value before marking specs verified.", { specVerified: "No spec values" });
    const vltOptions = i.vltOptions ? numList(i.vltOptions, "VLT options", "vltOptions", 100) : [];
    const rollWidthsIn = i.rollWidthsIn ? numList(i.rollWidthsIn, "Roll widths", "rollWidthsIn", 120) : [];
    const db = await getDb();
    if (i.manufacturerId) {
      const [m] = await db.select({ id: filmManufacturers.id }).from(filmManufacturers).where(and(eq(filmManufacturers.id, i.manufacturerId), eq(filmManufacturers.orgId, ctx.orgId))).limit(1);
      if (!m) throw badRequest("Unknown manufacturer.", { manufacturerId: "Choose a manufacturer" });
    }
    const values = {
      manufacturerId: i.manufacturerId,
      brand: i.brand,
      series: i.series,
      name: i.name,
      technology: i.technology,
      application: i.application,
      tier: i.tier || null,
      vltOptions,
      rollWidthsIn,
      rollLengthFt: i.rollLengthFt,
      costPerLinearFtCents: i.costPerLinearFt,
      priceAdjustBps: i.priceAdjust,
      pricePerSqftCents: i.pricePerSqft,
      warrantyLabel: i.warrantyLabel,
      warrantyMonths: i.warrantyMonths,
      warrantyTerms: i.warrantyTerms,
      installNotes: i.installNotes,
      specSheetUrl: i.specSheetUrl || null,
      sku: i.sku,
      barcode: i.barcode,
      description: i.description,
      isActive: i.isActive,
      position: i.position,
      specs,
      specSource: i.specSource || null,
      specVerified: i.specVerified,
    };
    let id = i.id;
    if (i.id) {
      const [before] = await db.select().from(filmProducts).where(and(eq(filmProducts.id, i.id), eq(filmProducts.orgId, ctx.orgId))).limit(1);
      if (!before) throw notFound("Film");
      await db.update(filmProducts).set(values).where(eq(filmProducts.id, i.id));
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: before.specVerified !== i.specVerified ? "film.spec_verification" : "film.update", entityType: "film_product", entityId: i.id, summary: `Film “${i.name}” updated${before.specVerified !== i.specVerified ? ` (specs ${i.specVerified ? "verified" : "unverified"})` : ""}`, before, after: values });
    } else {
      const [created] = await db.insert(filmProducts).values({ orgId: ctx.orgId, ...values }).returning();
      id = created.id;
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "film.create", entityType: "film_product", entityId: created.id, summary: `Film “${i.name}” added`, after: values });
    }
    await completeStepFromForm(db, ctx, form);
    refresh();
    revalidatePath("/", "layout");
    return { message: "Film saved.", data: { id } };
  });
}

export async function saveManufacturer(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({ id: zf.optUuid(), name: zf.req("Name", 120), website: z.string().trim().max(300).refine((v) => !v || /^https?:\/\//.test(v), "Use a full https:// URL").default(""), isVerifiedPartner: zf.bool(), notes: zf.optStr(1000) }),
    form,
    async (i) => {
      const ctx = await staffAction("settings.update");
      const db = await getDb();
      const values = { name: i.name, website: i.website || null, isVerifiedPartner: i.isVerifiedPartner, notes: i.notes };
      if (i.id) {
        const [before] = await db.select().from(filmManufacturers).where(and(eq(filmManufacturers.id, i.id), eq(filmManufacturers.orgId, ctx.orgId))).limit(1);
        if (!before) throw notFound("Manufacturer");
        await db.update(filmManufacturers).set(values).where(eq(filmManufacturers.id, i.id));
        await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "manufacturer.update", entityType: "film_manufacturer", entityId: i.id, summary: `Manufacturer “${i.name}” updated`, before, after: values });
      } else {
        const [created] = await db.insert(filmManufacturers).values({ orgId: ctx.orgId, ...values }).returning();
        await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "manufacturer.create", entityType: "film_manufacturer", entityId: created.id, summary: `Manufacturer “${i.name}” added` });
      }
      refresh();
      return { message: "Manufacturer saved." };
    },
  );
}

export async function deleteManufacturer(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("settings.update");
    const db = await getDb();
    const [m] = await db.select().from(filmManufacturers).where(and(eq(filmManufacturers.id, id), eq(filmManufacturers.orgId, ctx.orgId))).limit(1);
    if (!m) throw notFound("Manufacturer");
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(filmProducts).where(eq(filmProducts.manufacturerId, id));
    if (n > 0) throw badRequest(`${n} film product(s) use this manufacturer. Reassign them first.`);
    await db.delete(filmManufacturers).where(eq(filmManufacturers.id, id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "manufacturer.delete", entityType: "film_manufacturer", entityId: id, summary: `Manufacturer “${m.name}” deleted`, before: m });
    refresh();
    return { message: "Manufacturer deleted." };
  });
}

/* ─────────────────────────────── Vehicle classes & pricing ─────────────────────────────── */

const classSchema = z.object({
  id: zf.optUuid(),
  name: zf.req("Name", 80),
  key: z.string().trim().max(40).default(""),
  description: zf.optStr(500),
  complexitySurcharge: zf.money(),
  durationMultiplierPct: zf.int(50, 400),
  requiresManualReview: zf.bool(),
  position: zf.int(0, 99),
});

export async function saveVehicleClass(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(classSchema, form, async (i) => {
    const ctx = await staffAction("settings.update");
    const db = await getDb();
    const key = slugify(i.key || i.name).replace(/-/g, "_");
    const [dupe] = await db.select({ id: vehicleClasses.id }).from(vehicleClasses).where(and(eq(vehicleClasses.orgId, ctx.orgId), eq(vehicleClasses.key, key), i.id ? ne(vehicleClasses.id, i.id) : undefined)).limit(1);
    if (dupe) throw badRequest("Another class already uses that key.", { key: "Already in use" });
    const values = { name: i.name, key, description: i.description, complexitySurchargeCents: i.complexitySurcharge, durationMultiplierPct: i.durationMultiplierPct, requiresManualReview: i.requiresManualReview, position: i.position };
    if (i.id) {
      const [before] = await db.select().from(vehicleClasses).where(and(eq(vehicleClasses.id, i.id), eq(vehicleClasses.orgId, ctx.orgId))).limit(1);
      if (!before) throw notFound("Vehicle class");
      await db.update(vehicleClasses).set(values).where(eq(vehicleClasses.id, i.id));
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "vehicle_class.update", entityType: "vehicle_class", entityId: i.id, summary: `Vehicle class “${i.name}” updated`, before, after: values });
    } else {
      const [created] = await db.insert(vehicleClasses).values({ orgId: ctx.orgId, ...values }).returning();
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "vehicle_class.create", entityType: "vehicle_class", entityId: created.id, summary: `Vehicle class “${i.name}” added`, after: values });
    }
    refresh();
    return { message: "Vehicle class saved." };
  });
}

export async function savePriceGrid(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ vehicleClassId: zf.uuid(), locationId: zf.optUuid() }), form, async ({ vehicleClassId, locationId }) => {
    const ctx = await staffAction("settings.update");
    if (locationId && !canAccessLocation(ctx, locationId)) throw forbidden();
    const db = await getDb();
    const [cls] = await db.select().from(vehicleClasses).where(and(eq(vehicleClasses.id, vehicleClassId), eq(vehicleClasses.orgId, ctx.orgId))).limit(1);
    if (!cls) throw notFound("Vehicle class");
    const rows: GridRow[] = [];
    const errors: Record<string, string> = {};
    const money = zf.money();
    for (const key of COVERAGE_KEYS) {
      const enabled = form.get(`on_${key}`) === "on";
      const price = money.safeParse(String(form.get(`price_${key}`) ?? ""));
      const removal = money.safeParse(String(form.get(`removal_${key}`) ?? ""));
      const labor = Number(form.get(`labor_${key}`) ?? 0);
      if (!price.success) errors[`price_${key}`] = "Invalid amount";
      if (!removal.success) errors[`removal_${key}`] = "Invalid amount";
      if (!Number.isInteger(labor) || labor < 0 || labor > 1440) errors[`labor_${key}`] = "0–1440 minutes";
      if (enabled && price.success && price.data <= 0) errors[`price_${key}`] = "Enter a price or untick";
      rows.push({ coverageKey: key, enabled, priceCents: price.success ? price.data : 0, removalPriceCents: removal.success ? removal.data : 0, laborMinutes: Number.isInteger(labor) ? labor : 0 });
    }
    if (Object.keys(errors).length) throw badRequest("Fix the highlighted prices.", errors);
    await saveCoverageGrid(db, ctx, { vehicleClassId, locationId, rows });
    await completeStepFromForm(db, ctx, form);
    refresh();
    revalidatePath("/", "layout");
    return { message: `Prices saved for ${cls.name}${locationId ? " (location override)" : ""}. Instant quotes use them immediately.` };
  });
}

export async function saveClassOverride(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.optUuid(), make: zf.req("Make", 60), model: zf.req("Model", 60), vehicleClassId: zf.uuid(), note: zf.optStr(300) }), form, async (i) => {
    const ctx = await staffAction("settings.update");
    const db = await getDb();
    const [cls] = await db.select().from(vehicleClasses).where(and(eq(vehicleClasses.id, i.vehicleClassId), eq(vehicleClasses.orgId, ctx.orgId))).limit(1);
    if (!cls) throw badRequest("Choose a class.", { vehicleClassId: "Required" });
    const [dupe] = await db
      .select({ id: vehicleClassOverrides.id })
      .from(vehicleClassOverrides)
      .where(and(eq(vehicleClassOverrides.orgId, ctx.orgId), sql`lower(${vehicleClassOverrides.make}) = lower(${i.make})`, sql`lower(${vehicleClassOverrides.model}) = lower(${i.model})`, i.id ? ne(vehicleClassOverrides.id, i.id) : undefined))
      .limit(1);
    if (dupe) throw badRequest("That make and model already has an override.", { model: "Duplicate" });
    const values = { make: i.make, model: i.model, vehicleClassId: i.vehicleClassId, note: i.note };
    if (i.id) {
      const [before] = await db.select().from(vehicleClassOverrides).where(and(eq(vehicleClassOverrides.id, i.id), eq(vehicleClassOverrides.orgId, ctx.orgId))).limit(1);
      if (!before) throw notFound("Override");
      await db.update(vehicleClassOverrides).set(values).where(eq(vehicleClassOverrides.id, i.id));
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "vehicle_override.update", entityType: "vehicle_class_override", entityId: i.id, summary: `${i.make} ${i.model} → ${cls.name}`, before, after: values });
    } else {
      const [created] = await db.insert(vehicleClassOverrides).values({ orgId: ctx.orgId, ...values }).returning();
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "vehicle_override.create", entityType: "vehicle_class_override", entityId: created.id, summary: `${i.make} ${i.model} → ${cls.name}` });
    }
    refresh();
    return { message: "Override saved." };
  });
}

export async function deleteClassOverride(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("settings.update");
    const db = await getDb();
    const [before] = await db.select().from(vehicleClassOverrides).where(and(eq(vehicleClassOverrides.id, id), eq(vehicleClassOverrides.orgId, ctx.orgId))).limit(1);
    if (!before) throw notFound("Override");
    await db.delete(vehicleClassOverrides).where(eq(vehicleClassOverrides.id, id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "vehicle_override.delete", entityType: "vehicle_class_override", entityId: id, summary: `Removed override ${before.make} ${before.model}`, before });
    refresh();
    return { message: "Override removed." };
  });
}

const packageSchema = z.object({
  id: zf.optUuid(),
  name: zf.req("Name", 80),
  description: zf.optStr(500),
  coverageKeys: z.array(z.string()).default([]),
  discount: zf.money(),
  isFeatured: zf.bool(),
  isActive: zf.bool(),
  position: zf.int(0, 99),
});

export async function savePackage(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(packageSchema, form, async (i) => {
    const ctx = await staffAction("settings.update");
    const keys = i.coverageKeys.filter((k) => (COVERAGE_KEYS as string[]).includes(k));
    if (!keys.length) throw badRequest("Choose at least one window area.", { coverageKeys: "Required" });
    if (keys.includes("windshield") && keys.includes("sun_strip")) throw badRequest("Full windshield and sun strip cannot be combined.", { coverageKeys: "Conflicting areas" });
    if (keys.includes("sunroof") && keys.includes("panoramic_roof")) throw badRequest("Sunroof and panoramic roof cannot be combined.", { coverageKeys: "Conflicting areas" });
    const db = await getDb();
    const slug = slugify(i.name);
    const values = { name: i.name, slug, description: i.description, coverageKeys: keys, discountCents: i.discount, isFeatured: i.isFeatured, isActive: i.isActive, position: i.position };
    if (i.id) {
      const [before] = await db.select().from(packages).where(and(eq(packages.id, i.id), eq(packages.orgId, ctx.orgId))).limit(1);
      if (!before) throw notFound("Package");
      await db.update(packages).set(values).where(eq(packages.id, i.id));
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "package.update", entityType: "package", entityId: i.id, summary: `Package “${i.name}” updated`, before, after: values });
    } else {
      const [created] = await db.insert(packages).values({ orgId: ctx.orgId, ...values }).returning();
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "package.create", entityType: "package", entityId: created.id, summary: `Package “${i.name}” added`, after: values });
    }
    await completeStepFromForm(db, ctx, form);
    refresh();
    revalidatePath("/", "layout");
    return { message: "Package saved." };
  });
}

export async function deletePackage(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("settings.update");
    const db = await getDb();
    const [before] = await db.select().from(packages).where(and(eq(packages.id, id), eq(packages.orgId, ctx.orgId))).limit(1);
    if (!before) throw notFound("Package");
    await db.delete(packages).where(eq(packages.id, id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "package.delete", entityType: "package", entityId: id, summary: `Package “${before.name}” deleted`, before });
    refresh();
    return { message: "Package deleted." };
  });
}

/* ─────────────────────────────── Discount codes (settings + marketing) ─────────────────────────────── */

async function discountActor(write = true) {
  const ctx = await staffAction();
  const ok = write ? can(ctx, "settings.update") || can(ctx, "marketing.update") : can(ctx, "settings.view") || can(ctx, "marketing.view");
  if (!ok) throw forbidden();
  return ctx;
}

const discountSchema = z.object({
  id: zf.optUuid(),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,24}$/, "3–24 letters, numbers, - or _"),
  name: zf.req("Name", 120),
  kind: z.enum(["percent", "fixed"]),
  percent: z.string().trim().default(""),
  amount: zf.money(),
  minSubtotal: zf.money(),
  startsOn: zf.optDate(),
  endsOn: zf.optDate(),
  maxRedemptions: zf.optInt(),
  isActive: zf.bool(),
});

export async function saveDiscount(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(discountSchema, form, async (i) => {
    const ctx = await discountActor();
    let value = i.amount;
    if (i.kind === "percent") {
      const p = zPct(100).safeParse(i.percent);
      if (!p.success || p.data <= 0) throw badRequest("Enter a percentage between 0.01 and 100.", { percent: "e.g. 10" });
      value = p.data;
    } else if (value <= 0) throw badRequest("Enter a discount amount.", { amount: "Required" });
    if (i.startsOn && i.endsOn && i.endsOn < i.startsOn) throw badRequest("The end date must be after the start date.", { endsOn: "Before start" });
    if (i.maxRedemptions !== null && i.maxRedemptions < 1) throw badRequest("Max redemptions must be at least 1 (or blank for unlimited).", { maxRedemptions: "1 or more" });
    const db = await getDb();
    const [dupe] = await db.select({ id: discounts.id }).from(discounts).where(and(eq(discounts.orgId, ctx.orgId), eq(discounts.code, i.code), i.id ? ne(discounts.id, i.id) : undefined)).limit(1);
    if (dupe) throw badRequest("That code already exists.", { code: "Already in use" });
    const values = {
      code: i.code,
      name: i.name,
      kind: i.kind,
      value,
      minSubtotalCents: i.minSubtotal,
      startsAt: i.startsOn ? new Date(`${i.startsOn}T00:00:00Z`) : null,
      endsAt: i.endsOn ? new Date(`${i.endsOn}T23:59:59Z`) : null,
      maxRedemptions: i.maxRedemptions,
      isActive: i.isActive,
    };
    if (i.id) {
      const [before] = await db.select().from(discounts).where(and(eq(discounts.id, i.id), eq(discounts.orgId, ctx.orgId))).limit(1);
      if (!before) throw notFound("Discount");
      await db.update(discounts).set(values).where(eq(discounts.id, i.id));
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "discount.update", entityType: "discount", entityId: i.id, summary: `Discount ${i.code} updated`, before, after: values });
    } else {
      const [created] = await db.insert(discounts).values({ orgId: ctx.orgId, ...values }).returning();
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "discount.create", entityType: "discount", entityId: created.id, summary: `Discount ${i.code} created`, after: values });
    }
    refresh();
    return { message: "Discount code saved." };
  });
}

export async function toggleDiscount(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid(), isActive: zf.bool() }), form, async ({ id, isActive }) => {
    const ctx = await discountActor();
    const db = await getDb();
    const [before] = await db.select().from(discounts).where(and(eq(discounts.id, id), eq(discounts.orgId, ctx.orgId))).limit(1);
    if (!before) throw notFound("Discount");
    await db.update(discounts).set({ isActive }).where(eq(discounts.id, id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "discount.toggle", entityType: "discount", entityId: id, summary: `Discount ${before.code} ${isActive ? "activated" : "deactivated"}`, before: { isActive: before.isActive }, after: { isActive } });
    refresh();
    return { message: isActive ? "Activated." : "Deactivated." };
  });
}