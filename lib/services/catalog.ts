import { and, asc, eq, isNull, or, inArray } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import {
  coveragePrices,
  discounts,
  filmProducts,
  fleetAccounts,
  fleetPriceOverrides,
  locations,
  packages,
  serviceCategories,
  services,
  vehicleClasses,
  vehicleClassOverrides,
} from "@/lib/db/schema";
import type { AutoCatalog } from "@/lib/pricing/automotive";
import type { CoverageKey } from "@/lib/catalog/coverage";
import { getSetting } from "@/lib/settings";
import { badRequest } from "@/lib/errors";

export async function listVehicleClasses(db: DbOrTx, orgId: string) {
  return db.select().from(vehicleClasses).where(eq(vehicleClasses.orgId, orgId)).orderBy(asc(vehicleClasses.position));
}

export async function listFilms(db: DbOrTx, orgId: string, application?: "automotive" | "architectural") {
  const rows = await db
    .select()
    .from(filmProducts)
    .where(and(eq(filmProducts.orgId, orgId), eq(filmProducts.isActive, true)))
    .orderBy(asc(filmProducts.position));
  return application ? rows.filter((f) => f.application === application || f.application === "both") : rows;
}

export async function listPackages(db: DbOrTx, orgId: string) {
  return db.select().from(packages).where(and(eq(packages.orgId, orgId), eq(packages.isActive, true))).orderBy(asc(packages.position));
}

export async function listServices(db: DbOrTx, orgId: string, opts: { enabledOnly?: boolean } = {}) {
  return db
    .select({ service: services, category: serviceCategories })
    .from(services)
    .innerJoin(serviceCategories, eq(serviceCategories.id, services.categoryId))
    .where(and(eq(services.orgId, orgId), opts.enabledOnly ? eq(services.isEnabled, true) : undefined))
    .orderBy(asc(serviceCategories.position), asc(services.position));
}

/** Add-ons are enabled flat-priced services in the "addon" category. */
export async function listAddons(db: DbOrTx, orgId: string) {
  const rows = await listServices(db, orgId, { enabledOnly: true });
  return rows.filter((r) => r.category.key === "addon" && r.service.pricingMode === "flat").map((r) => r.service);
}

export async function resolveVehicleClass(db: DbOrTx, orgId: string, make: string, model: string, fallbackKey: string | null) {
  const [override] = await db
    .select()
    .from(vehicleClassOverrides)
    .where(and(eq(vehicleClassOverrides.orgId, orgId), eq(vehicleClassOverrides.make, make), eq(vehicleClassOverrides.model, model)))
    .limit(1);
  if (override) return override.vehicleClassId;
  if (!fallbackKey) return null;
  const [cls] = await db.select().from(vehicleClasses).where(and(eq(vehicleClasses.orgId, orgId), eq(vehicleClasses.key, fallbackKey))).limit(1);
  return cls?.id ?? null;
}

export async function findDiscount(db: DbOrTx, orgId: string, code: string | null | undefined) {
  if (!code) return null;
  const [d] = await db.select().from(discounts).where(and(eq(discounts.orgId, orgId), eq(discounts.code, code.trim().toUpperCase()), eq(discounts.isActive, true))).limit(1);
  if (!d) return null;
  const now = new Date();
  if ((d.startsAt && d.startsAt > now) || (d.endsAt && d.endsAt < now)) return null;
  if (d.maxRedemptions !== null && d.redemptions >= d.maxRedemptions) return null;
  return d;
}

/** Loads everything the automotive engine needs, applying location and fleet overrides. */
export async function loadAutoCatalog(
  db: DbOrTx,
  orgId: string,
  input: { vehicleClassId: string; filmId: string; locationId: string; fleetAccountId?: string | null; discountCode?: string | null },
): Promise<AutoCatalog> {
  const [cls] = await db.select().from(vehicleClasses).where(and(eq(vehicleClasses.orgId, orgId), eq(vehicleClasses.id, input.vehicleClassId))).limit(1);
  if (!cls) throw badRequest("Unknown vehicle class.");
  const [film] = await db.select().from(filmProducts).where(and(eq(filmProducts.orgId, orgId), eq(filmProducts.id, input.filmId), eq(filmProducts.isActive, true))).limit(1);
  if (!film) throw badRequest("Unknown or inactive film.");
  const [loc] = await db.select().from(locations).where(and(eq(locations.orgId, orgId), eq(locations.id, input.locationId))).limit(1);
  if (!loc) throw badRequest("Unknown location.");

  const priceRows = await db
    .select()
    .from(coveragePrices)
    .where(and(eq(coveragePrices.orgId, orgId), eq(coveragePrices.vehicleClassId, cls.id), or(isNull(coveragePrices.locationId), eq(coveragePrices.locationId, loc.id))));
  const prices: AutoCatalog["coveragePrices"] = {};
  for (const r of priceRows.sort((a, b) => (a.locationId ? 1 : 0) - (b.locationId ? 1 : 0))) {
    prices[r.coverageKey as CoverageKey] = { priceCents: r.priceCents, removalPriceCents: r.removalPriceCents, laborMinutes: r.laborMinutes };
  }

  let fleet: AutoCatalog["fleet"] = null;
  if (input.fleetAccountId) {
    const [acct] = await db.select().from(fleetAccounts).where(and(eq(fleetAccounts.orgId, orgId), eq(fleetAccounts.id, input.fleetAccountId))).limit(1);
    if (acct) {
      const ovr = await db.select().from(fleetPriceOverrides).where(and(eq(fleetPriceOverrides.fleetAccountId, acct.id), eq(fleetPriceOverrides.vehicleClassId, cls.id)));
      fleet = { name: acct.name, discountBps: acct.discountBps, overrides: Object.fromEntries(ovr.map((o) => [o.coverageKey, o.priceCents])) };
    }
  }

  const pricing = await getSetting(db, orgId, "pricing");
  const discount = await findDiscount(db, orgId, input.discountCode);
  const addons = await listAddons(db, orgId);
  const pkgs = await listPackages(db, orgId);

  return {
    vehicleClass: {
      id: cls.id,
      name: cls.name,
      complexitySurchargeCents: cls.complexitySurchargeCents,
      durationMultiplierPct: cls.durationMultiplierPct,
      requiresManualReview: cls.requiresManualReview,
    },
    coveragePrices: prices,
    film: { id: film.id, name: film.name, technology: film.technology, priceAdjustBps: film.priceAdjustBps, vltOptions: film.vltOptions },
    fleet,
    packages: pkgs.map((p) => ({ id: p.id, name: p.name, coverageKeys: p.coverageKeys, discountCents: p.discountCents })),
    discount: discount ? { code: discount.code, name: discount.name, kind: discount.kind, value: discount.value, minSubtotalCents: discount.minSubtotalCents } : null,
    addons: addons.map((a) => ({ id: a.id, name: a.name, priceCents: a.flatPriceCents, durationMin: a.durationMin, taxable: a.taxable })),
    taxRateBps: loc.taxRateBps,
    taxLabor: loc.taxLabor,
    minimumOrderCents: pricing.minimumOrderCents,
    deposit: { type: pricing.depositType, value: pricing.depositValue, minimumCents: pricing.depositMinimumCents },
  };
}

export async function filmsByIds(db: DbOrTx, orgId: string, ids: string[]) {
  if (!ids.length) return [];
  return db.select().from(filmProducts).where(and(eq(filmProducts.orgId, orgId), inArray(filmProducts.id, ids)));
}
