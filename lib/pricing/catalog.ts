import { getDb } from "@/lib/db";
import { addons, packages, pricingRules, vehicleClasses } from "@/lib/db/schema";
import type { PricingCatalog } from "@/lib/pricing/engine";

export async function loadPricingCatalog(): Promise<PricingCatalog> {
  const db = await getDb();
  const [classes, pkgs, ads, rules] = await Promise.all([
    db.select().from(vehicleClasses),
    db.select().from(packages),
    db.select().from(addons),
    db.select().from(pricingRules),
  ]);
  return {
    classes: classes.map((c) => ({ id: c.id, slug: c.slug, name: c.name })),
    packages: pkgs.map((p) => ({ id: p.id, slug: p.slug, name: p.name })),
    addons: ads.map((a) => ({
      id: a.id,
      slug: a.slug,
      name: a.name,
      defaultPriceCents: a.defaultPriceCents,
    })),
    rules: rules.map((r) => ({
      vehicleClassId: r.vehicleClassId,
      packageId: r.packageId,
      addonId: r.addonId,
      coverage: r.coverage,
      priceCents: r.priceCents,
      laborCents: r.laborCents,
      active: r.active,
    })),
  };
}
