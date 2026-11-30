import { applyBps, allocateProportionally } from "@/lib/money";
import { COVERAGE_CONFLICTS, coverageLabel, type CoverageKey } from "@/lib/catalog/coverage";
import { FILM_TECHNOLOGY_LABELS } from "@/lib/catalog/coverage";

/** Authoritative automotive pricing. Pure: callers load catalog data from the DB. */

export type DepositRule = { type: "percent" | "fixed" | "none"; value: number; minimumCents: number };

export type AutoCatalog = {
  vehicleClass: {
    id: string;
    name: string;
    complexitySurchargeCents: number;
    durationMultiplierPct: number;
    requiresManualReview: boolean;
  };
  /** Already resolved for the location (location override → org default). */
  coveragePrices: Partial<Record<CoverageKey, { priceCents: number; removalPriceCents: number; laborMinutes: number }>>;
  film: {
    id: string;
    name: string;
    technology: string;
    priceAdjustBps: number;
    vltOptions: number[];
  };
  fleet?: { name: string; discountBps: number; overrides: Partial<Record<CoverageKey, number>> } | null;
  packages: { id: string; name: string; coverageKeys: string[]; discountCents: number }[];
  discount?: { code: string; name: string; kind: "percent" | "fixed"; value: number; minSubtotalCents: number } | null;
  addons: { id: string; name: string; priceCents: number; durationMin: number; taxable: boolean }[];
  taxRateBps: number;
  taxLabor: boolean;
  minimumOrderCents: number;
  deposit: DepositRule;
};

export type AutoInput = {
  coverage: CoverageKey[];
  removal: CoverageKey[];
  vlt?: number | null;
  addonIds?: string[];
};

export type QuoteLine = {
  kind: "film" | "removal" | "surcharge" | "addon" | "discount" | "adjustment";
  description: string;
  quantity: number;
  unitPriceCents: number;
  totalCents: number;
  taxable: boolean;
  coverageKey?: string;
};

export type QuoteResult = {
  ok: boolean;
  lines: QuoteLine[];
  subtotalCents: number;
  discountCents: number;
  taxableCents: number;
  taxCents: number;
  totalCents: number;
  depositCents: number;
  durationMin: number;
  appliedPackage: string | null;
  manualReview: { required: boolean; reasons: string[] };
  warnings: string[];
};

export function computeDeposit(totalCents: number, rule: DepositRule) {
  if (rule.type === "none" || totalCents <= 0) return 0;
  const raw = rule.type === "percent" ? applyBps(totalCents, rule.value) : rule.value;
  return Math.min(totalCents, Math.max(raw, rule.minimumCents));
}

export function priceAutomotive(input: AutoInput, cat: AutoCatalog): QuoteResult {
  const warnings: string[] = [];
  const reasons: string[] = [];
  const empty = (extra: Partial<QuoteResult> = {}): QuoteResult => ({
    ok: false,
    lines: [],
    subtotalCents: 0,
    discountCents: 0,
    taxableCents: 0,
    taxCents: 0,
    totalCents: 0,
    depositCents: 0,
    durationMin: 0,
    appliedPackage: null,
    manualReview: { required: true, reasons },
    warnings,
    ...extra,
  });

  if (cat.vehicleClass.requiresManualReview) {
    reasons.push(`${cat.vehicleClass.name} vehicles are quoted by a specialist after review.`);
    return empty();
  }

  let coverage = Array.from(new Set(input.coverage));
  for (const [a, b] of COVERAGE_CONFLICTS) {
    if (coverage.includes(a) && coverage.includes(b)) {
      coverage = coverage.filter((k) => k !== b);
      warnings.push(`${coverageLabel(b)} is not needed with ${coverageLabel(a)} and was removed.`);
    }
  }
  const removal = Array.from(new Set(input.removal));

  if (coverage.length === 0 && removal.length === 0 && !(input.addonIds?.length)) {
    reasons.push("Select at least one window or service.");
    return empty({ manualReview: { required: false, reasons } });
  }

  if (input.vlt != null && cat.film.vltOptions.length > 0 && !cat.film.vltOptions.includes(input.vlt)) {
    reasons.push(`${input.vlt}% is not an available shade for ${cat.film.name}.`);
    return empty({ manualReview: { required: false, reasons } });
  }

  const lines: QuoteLine[] = [];
  let durationMin = 0;
  const tech = FILM_TECHNOLOGY_LABELS[cat.film.technology] ?? cat.film.technology;
  const shade = input.vlt != null ? ` · ${input.vlt}%` : "";

  for (const key of coverage) {
    const price = cat.coveragePrices[key];
    if (!price) {
      reasons.push(`${coverageLabel(key)} is not priced for ${cat.vehicleClass.name} vehicles.`);
      continue;
    }
    const base = cat.fleet?.overrides[key] ?? price.priceCents;
    const unit = base + applyBps(base, cat.film.priceAdjustBps);
    lines.push({
      kind: "film",
      description: `${coverageLabel(key)} — ${cat.film.name} (${tech}${shade})`,
      quantity: 1,
      unitPriceCents: unit,
      totalCents: unit,
      taxable: cat.taxLabor,
      coverageKey: key,
    });
    durationMin += price.laborMinutes;
  }

  for (const key of removal) {
    const price = cat.coveragePrices[key];
    if (!price || price.removalPriceCents <= 0) {
      reasons.push(`Removal of existing film on ${coverageLabel(key).toLowerCase()} needs an in-person look.`);
      continue;
    }
    lines.push({
      kind: "removal",
      description: `Existing tint removal — ${coverageLabel(key)}`,
      quantity: 1,
      unitPriceCents: price.removalPriceCents,
      totalCents: price.removalPriceCents,
      taxable: cat.taxLabor,
      coverageKey: key,
    });
    durationMin += Math.round(price.laborMinutes * 0.75);
  }

  if (reasons.length > 0) return empty();

  if (coverage.length > 0 && cat.vehicleClass.complexitySurchargeCents > 0) {
    lines.push({
      kind: "surcharge",
      description: `${cat.vehicleClass.name} complexity`,
      quantity: 1,
      unitPriceCents: cat.vehicleClass.complexitySurchargeCents,
      totalCents: cat.vehicleClass.complexitySurchargeCents,
      taxable: cat.taxLabor,
    });
  }

  for (const id of input.addonIds ?? []) {
    const addon = cat.addons.find((a) => a.id === id);
    if (!addon) continue;
    lines.push({ kind: "addon", description: addon.name, quantity: 1, unitPriceCents: addon.priceCents, totalCents: addon.priceCents, taxable: addon.taxable });
    durationMin += addon.durationMin;
  }

  durationMin = Math.round((durationMin * cat.vehicleClass.durationMultiplierPct) / 100);

  const gross = lines.reduce((s, l) => s + l.totalCents, 0);
  const discountLines: QuoteLine[] = [];

  // Best matching package: the one covering the most selected pieces with a discount.
  const pkg = cat.packages
    .filter((p) => p.discountCents > 0 && p.coverageKeys.length > 0 && p.coverageKeys.every((k) => coverage.includes(k as CoverageKey)))
    .sort((a, b) => b.coverageKeys.length - a.coverageKeys.length || b.discountCents - a.discountCents)[0];
  if (pkg) discountLines.push({ kind: "discount", description: `${pkg.name} package savings`, quantity: 1, unitPriceCents: -pkg.discountCents, totalCents: -pkg.discountCents, taxable: true });

  if (cat.fleet && cat.fleet.discountBps > 0) {
    const filmTotal = lines.filter((l) => l.kind === "film" && !cat.fleet!.overrides[l.coverageKey as CoverageKey]).reduce((s, l) => s + l.totalCents, 0);
    const amt = applyBps(filmTotal, cat.fleet.discountBps);
    if (amt > 0) discountLines.push({ kind: "discount", description: `${cat.fleet.name} account pricing`, quantity: 1, unitPriceCents: -amt, totalCents: -amt, taxable: true });
  }

  const afterAuto = gross + discountLines.reduce((s, l) => s + l.totalCents, 0);
  if (cat.discount) {
    if (afterAuto >= cat.discount.minSubtotalCents) {
      const amt = Math.min(afterAuto, cat.discount.kind === "percent" ? applyBps(afterAuto, cat.discount.value) : cat.discount.value);
      if (amt > 0) discountLines.push({ kind: "discount", description: `Promo ${cat.discount.code} — ${cat.discount.name}`, quantity: 1, unitPriceCents: -amt, totalCents: -amt, taxable: true });
    } else {
      warnings.push(`Promo ${cat.discount.code} applies to orders over the minimum and was not applied.`);
    }
  }

  const discountCents = discountLines.reduce((s, l) => s - l.totalCents, 0);
  let net = gross - discountCents;

  const allLines = [...lines, ...discountLines];
  if (net < cat.minimumOrderCents) {
    const adj = cat.minimumOrderCents - net;
    allLines.push({ kind: "adjustment", description: "Minimum order adjustment", quantity: 1, unitPriceCents: adj, totalCents: adj, taxable: cat.taxLabor });
    net += adj;
  }

  // Tax: discounts reduce the taxable base proportionally to each positive line.
  const positive = allLines.filter((l) => l.totalCents > 0);
  const discountShares = allocateProportionally(discountCents, positive.map((l) => l.totalCents));
  const taxableCents = positive.reduce((s, l, i) => s + (l.taxable ? l.totalCents - discountShares[i] : 0), 0);
  const taxCents = applyBps(Math.max(0, taxableCents), cat.taxRateBps);
  const totalCents = net + taxCents;

  return {
    ok: true,
    lines: allLines,
    subtotalCents: gross,
    discountCents,
    taxableCents: Math.max(0, taxableCents),
    taxCents,
    totalCents,
    depositCents: computeDeposit(totalCents, cat.deposit),
    durationMin,
    appliedPackage: pkg?.name ?? null,
    manualReview: { required: false, reasons: [] },
    warnings,
  };
}
