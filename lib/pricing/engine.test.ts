import { describe, expect, it } from "vitest";
import { computeQuote, type PricingCatalog } from "@/lib/pricing/engine";

const catalog: PricingCatalog = {
  classes: [{ id: "truck", slug: "truck", name: "Truck" }],
  packages: [{ id: "pc", slug: "premium-ceramic", name: "Premium Ceramic" }],
  addons: [
    { id: "ws", slug: "windshield", name: "Windshield", defaultPriceCents: 19900 },
    { id: "rm", slug: "tint-removal", name: "Tint Removal", defaultPriceCents: 10000 },
  ],
  rules: [
    {
      vehicleClassId: "truck",
      packageId: "pc",
      addonId: null,
      coverage: "full_vehicle",
      priceCents: 44900,
      laborCents: 0,
      active: true,
    },
    {
      vehicleClassId: "truck",
      packageId: null,
      addonId: "ws",
      coverage: null,
      priceCents: 19900,
      laborCents: 0,
      active: true,
    },
    {
      vehicleClassId: "truck",
      packageId: null,
      addonId: "rm",
      coverage: null,
      priceCents: 10000,
      laborCents: 0,
      active: true,
    },
  ],
};

describe("pricing engine", () => {
  it("prices a 2025 F-150 premium ceramic with windshield and removal at $748", () => {
    const result = computeQuote(
      {
        vehicleClassSlug: "truck",
        packageSlug: "premium-ceramic",
        coverage: "full_vehicle",
        windshield: true,
        tintRemoval: true,
      },
      catalog,
    );
    expect(result.subtotalCents).toBe(74800);
    expect(result.totalCents).toBe(74800);
    expect(result.lines.map((l) => l.label)).toEqual([
      "Premium Ceramic — Full Vehicle",
      "Windshield",
      "Tint Removal",
    ]);
  });
});
