import { describe, expect, it } from "vitest";
import { priceAutomotive, computeDeposit, type AutoCatalog } from "@/lib/pricing/automotive";
import { priceArchitectural, type ArchRates } from "@/lib/pricing/architectural";

const sedan: AutoCatalog = {
  vehicleClass: { id: "c-sedan", name: "Sedan", complexitySurchargeCents: 0, durationMultiplierPct: 100, requiresManualReview: false },
  coveragePrices: {
    front_two: { priceCents: 9900, removalPriceCents: 6000, laborMinutes: 45 },
    rear_sides: { priceCents: 11900, removalPriceCents: 6000, laborMinutes: 60 },
    rear_windshield: { priceCents: 9900, removalPriceCents: 9000, laborMinutes: 60 },
    windshield: { priceCents: 21900, removalPriceCents: 5000, laborMinutes: 75 },
    sun_strip: { priceCents: 3900, removalPriceCents: 2500, laborMinutes: 20 },
  },
  film: { id: "f-ceramic", name: "Ceramic Series", technology: "ceramic", priceAdjustBps: 4000, vltOptions: [5, 15, 20, 35, 50, 70] },
  fleet: null,
  packages: [{ id: "p-full", name: "Full Vehicle", coverageKeys: ["front_two", "rear_sides", "rear_windshield"], discountCents: 3000 }],
  discount: null,
  addons: [{ id: "a-headlight", name: "Headlight protection film", priceCents: 8900, durationMin: 30, taxable: true }],
  taxRateBps: 825,
  taxLabor: true,
  minimumOrderCents: 9900,
  deposit: { type: "percent", value: 2500, minimumCents: 5000 },
};

describe("automotive pricing engine", () => {
  it("prices a ceramic full-vehicle package with package savings, tax and deposit", () => {
    const r = priceAutomotive({ coverage: ["front_two", "rear_sides", "rear_windshield"], removal: [], vlt: 20 }, sedan);
    expect(r.ok).toBe(true);
    // 9900+40% = 13860, 11900+40% = 16660, 9900+40% = 13860
    expect(r.subtotalCents).toBe(44380);
    expect(r.discountCents).toBe(3000);
    expect(r.taxCents).toBe(3414); // 8.25% of 41,380
    expect(r.totalCents).toBe(44794);
    expect(r.depositCents).toBe(11199); // 25% of 44,794 rounded half-up
    expect(r.durationMin).toBe(165);
    expect(r.appliedPackage).toBe("Full Vehicle");
    expect(r.lines.reduce((s, l) => s + l.totalCents, 0) + r.taxCents).toBe(r.totalCents);
  });

  it("routes manual-review vehicle classes instead of producing a price", () => {
    const r = priceAutomotive({ coverage: ["front_two"], removal: [] }, { ...sedan, vehicleClass: { ...sedan.vehicleClass, name: "Exotic", requiresManualReview: true } });
    expect(r.ok).toBe(false);
    expect(r.totalCents).toBe(0);
    expect(r.manualReview.required).toBe(true);
  });

  it("requires review when a selected window has no configured price", () => {
    const r = priceAutomotive({ coverage: ["panoramic_roof"], removal: [] }, sedan);
    expect(r.ok).toBe(false);
    expect(r.manualReview.reasons[0]).toMatch(/not priced/);
  });

  it("drops a sun strip when the full windshield is selected", () => {
    const r = priceAutomotive({ coverage: ["windshield", "sun_strip"], removal: [] }, sedan);
    expect(r.lines.some((l) => l.coverageKey === "sun_strip")).toBe(false);
    expect(r.warnings.length).toBe(1);
  });

  it("rejects shades the film doesn't come in", () => {
    const r = priceAutomotive({ coverage: ["front_two"], removal: [], vlt: 30 }, sedan);
    expect(r.ok).toBe(false);
  });

  it("adds a minimum-order adjustment for small jobs", () => {
    const r = priceAutomotive({ coverage: ["sun_strip"], removal: [] }, { ...sedan, minimumOrderCents: 15000 });
    const adj = r.lines.find((l) => l.kind === "adjustment");
    expect(adj?.totalCents).toBe(15000 - (3900 + 1560));
    expect(r.subtotalCents - r.discountCents + (adj?.totalCents ?? 0)).toBe(15000);
  });

  it("applies promo codes only above their minimum", () => {
    const promo = { code: "WELCOME10", name: "10% off", kind: "percent" as const, value: 1000, minSubtotalCents: 20000 };
    const big = priceAutomotive({ coverage: ["front_two", "rear_sides", "rear_windshield"], removal: [] }, { ...sedan, discount: promo });
    expect(big.discountCents).toBe(3000 + 4138); // package + 10% of 41,380
    const small = priceAutomotive({ coverage: ["front_two"], removal: [] }, { ...sedan, discount: promo });
    expect(small.discountCents).toBe(0);
    expect(small.warnings[0]).toMatch(/WELCOME10/);
  });

  it("uses fleet overrides and account discounts", () => {
    const r = priceAutomotive(
      { coverage: ["front_two", "rear_sides"], removal: [] },
      { ...sedan, film: { ...sedan.film, priceAdjustBps: 0 }, packages: [], fleet: { name: "Lone Star", discountBps: 1500, overrides: { front_two: 7500 } } },
    );
    // front_two override 7500 (no account %), rear_sides 11900 − 15% = 1785 off
    expect(r.subtotalCents).toBe(7500 + 11900);
    expect(r.discountCents).toBe(1785);
  });

  it("prices removal and add-ons and extends duration", () => {
    const r = priceAutomotive({ coverage: ["front_two"], removal: ["rear_windshield"], addonIds: ["a-headlight"] }, sedan);
    expect(r.lines.find((l) => l.kind === "removal")?.totalCents).toBe(9000);
    expect(r.lines.find((l) => l.kind === "addon")?.totalCents).toBe(8900);
    expect(r.durationMin).toBe(45 + 45 + 30);
  });

  it("caps deposits at the total and enforces the minimum", () => {
    expect(computeDeposit(10000, { type: "percent", value: 2500, minimumCents: 5000 })).toBe(5000);
    expect(computeDeposit(3000, { type: "fixed", value: 5000, minimumCents: 0 })).toBe(3000);
    expect(computeDeposit(50000, { type: "none", value: 0, minimumCents: 0 })).toBe(0);
  });
});

const rates: ArchRates = {
  laborRateCents: 6500,
  minutesPerSqft: 2.5,
  removalMinutesPerSqft: 2,
  wasteBps: 1500,
  trimAllowanceIn: 1,
  overheadBps: 1500,
  marginBps: 3500,
  minimumProjectCents: 35000,
  travelMiles: 0,
  travelPerMileCents: 150,
  ladderFeeCents: 2500,
  liftDayCents: 45000,
  scaffoldDayCents: 60000,
  removalMaterialPerSqftCents: 50,
  taxRateBps: 0,
  deposit: { type: "percent", value: 2500, minimumCents: 5000 },
};
const solar = { id: "f-solar", name: "Solar Control 35", technology: "solar", costPerLinearFtCents: 320, rollWidthsIn: [48, 60, 72] };

describe("architectural estimating engine", () => {
  it("computes square footage, roll usage, cost-plus price and the minimum charge", () => {
    const r = priceArchitectural([{ room: "Kitchen", widthIn: 60, heightIn: 48, quantity: 2, glassType: "single_clear", accessRequirement: "none", existingFilm: false }], [solar], rates);
    const o = r.options[0];
    expect(o.totalSqft).toBe(40);
    expect(o.windows[0].rollWidthIn).toBe(60); // 48 + 2" trim fits a 60" roll
    expect(o.materialLinearFt).toBe(11.88); // 10.33 ft × 1.15 waste
    expect(o.costs.materialCents).toBe(3802);
    expect(o.costs.laborCents).toBe(10833); // 100 min at $65/h
    expect(o.costs.overheadCents).toBe(2195);
    expect(o.minimumApplied).toBe(true);
    expect(o.subtotalCents).toBe(35000);
    expect(r.review.required).toBe(false);
  });

  it("flags glass that needs a compatibility review and panes wider than any roll", () => {
    const r = priceArchitectural(
      [
        { room: "Living", widthIn: 96, heightIn: 60, quantity: 1, glassType: "dual_pane", accessRequirement: "lift", existingFilm: true },
        { room: "Atrium", widthIn: 90, heightIn: 90, quantity: 1, glassType: "single_clear", accessRequirement: "none", existingFilm: false },
      ],
      [solar],
      { ...rates, travelMiles: 10 },
    );
    expect(r.review.required).toBe(true);
    expect(r.review.reasons.some((x) => /dual-pane/i.test(x))).toBe(true);
    expect(r.review.reasons.some((x) => /roll width/i.test(x))).toBe(true);
    const o = r.options[0];
    expect(o.costs.equipmentCents).toBeGreaterThanOrEqual(45000);
    expect(o.costs.removalCents).toBeGreaterThan(0);
    expect(o.rooms.reduce((s, x) => s + x.priceCents, 0)).toBe(o.subtotalCents);
  });
});
