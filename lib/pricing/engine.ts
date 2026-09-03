export type Coverage =
  | "full_vehicle"
  | "rear_half"
  | "rear_windshield_only"
  | "front_two"
  | "custom";

export type QuoteInput = {
  vehicleClassSlug: string;
  packageSlug: string;
  coverage: Coverage;
  windshield?: boolean;
  windshieldStrip?: boolean;
  sunroof?: boolean;
  panoramicRoof?: boolean;
  tintRemoval?: boolean;
  addonSlugs?: string[];
  discountCents?: number;
  taxRateBps?: number;
};

export type PricingCatalog = {
  classes: { id: string; slug: string; name: string }[];
  packages: { id: string; slug: string; name: string }[];
  addons: { id: string; slug: string; name: string; defaultPriceCents: number }[];
  rules: {
    vehicleClassId: string;
    packageId: string | null;
    addonId: string | null;
    coverage: Coverage | null;
    priceCents: number;
    laborCents: number;
    active: boolean;
  }[];
};

export type QuoteLine = {
  kind: string;
  label: string;
  totalCents: number;
  packageId?: string;
  addonId?: string;
};

export type QuoteResult = {
  lines: QuoteLine[];
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
};

function findClass(catalog: PricingCatalog, slug: string) {
  return catalog.classes.find((c) => c.slug === slug);
}
function findPackage(catalog: PricingCatalog, slug: string) {
  return catalog.packages.find((p) => p.slug === slug);
}

function rulePrice(
  catalog: PricingCatalog,
  classId: string,
  packageId: string | null,
  coverage: Coverage | null,
  addonId: string | null,
) {
  const match = catalog.rules.find(
    (r) =>
      r.active &&
      r.vehicleClassId === classId &&
      (packageId ? r.packageId === packageId : r.packageId === null) &&
      (addonId ? r.addonId === addonId : r.addonId === null) &&
      (coverage ? r.coverage === coverage || r.coverage === null : r.coverage === null),
  );
  return match ? match.priceCents + match.laborCents : null;
}

export function computeQuote(input: QuoteInput, catalog: PricingCatalog): QuoteResult {
  const cls = findClass(catalog, input.vehicleClassSlug);
  const pkg = findPackage(catalog, input.packageSlug);
  if (!cls || !pkg) {
    throw new Error("Unknown vehicle class or package");
  }

  const lines: QuoteLine[] = [];
  const coverageLabel: Record<Coverage, string> = {
    full_vehicle: "Full Vehicle",
    rear_half: "Rear Half",
    rear_windshield_only: "Rear Windshield",
    front_two: "Front Two Windows",
    custom: "Custom Coverage",
  };

  const packagePrice =
    rulePrice(catalog, cls.id, pkg.id, input.coverage, null) ??
    rulePrice(catalog, cls.id, pkg.id, "full_vehicle", null);
  if (packagePrice === null) {
    throw new Error("No pricing rule for this class and package");
  }
  lines.push({
    kind: "package",
    label: `${pkg.name} — ${coverageLabel[input.coverage]}`,
    totalCents: packagePrice,
    packageId: pkg.id,
  });

  const addonFlags: { slug: string; enabled?: boolean; fallbackLabel: string }[] = [
    { slug: "windshield", enabled: input.windshield, fallbackLabel: "Windshield" },
    { slug: "windshield-strip", enabled: input.windshieldStrip, fallbackLabel: "Windshield Strip" },
    { slug: "sunroof", enabled: input.sunroof, fallbackLabel: "Sunroof" },
    { slug: "panoramic-roof", enabled: input.panoramicRoof, fallbackLabel: "Panoramic Roof" },
    { slug: "tint-removal", enabled: input.tintRemoval, fallbackLabel: "Tint Removal" },
  ];

  for (const flag of addonFlags) {
    if (!flag.enabled) continue;
    const addon = catalog.addons.find((a) => a.slug === flag.slug);
    if (!addon) continue;
    const price =
      rulePrice(catalog, cls.id, null, null, addon.id) ?? addon.defaultPriceCents;
    lines.push({ kind: "addon", label: addon.name, totalCents: price, addonId: addon.id });
  }

  for (const slug of input.addonSlugs ?? []) {
    if (addonFlags.some((f) => f.slug === slug)) continue;
    const addon = catalog.addons.find((a) => a.slug === slug);
    if (!addon) continue;
    const price = rulePrice(catalog, cls.id, null, null, addon.id) ?? addon.defaultPriceCents;
    lines.push({ kind: "addon", label: addon.name, totalCents: price, addonId: addon.id });
  }

  const subtotalCents = lines.reduce((sum, l) => sum + l.totalCents, 0);
  const discountCents = Math.min(input.discountCents ?? 0, subtotalCents);
  const taxable = subtotalCents - discountCents;
  const taxCents = Math.round(taxable * ((input.taxRateBps ?? 0) / 10000));
  return {
    lines,
    subtotalCents,
    discountCents,
    taxCents,
    totalCents: taxable + taxCents,
  };
}
