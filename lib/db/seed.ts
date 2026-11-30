import bcrypt from "bcryptjs";
import { and, eq, sql } from "drizzle-orm";
import type { Db, DbOrTx } from "./index";
import * as t from "./schema";
import { DEFAULT_ROLES } from "@/lib/auth/permissions";
import { writeSetting } from "@/lib/settings";
import { BLOG_POSTS, FAQS, POLICIES, cmsPages } from "./seed-content";
import { normalizePhone, randomCode } from "@/lib/utils";
import { zonedToUtc, addDaysToKey, zonedDateKey, addMinutes } from "@/lib/dates";
import type { CoverageKey } from "@/lib/catalog/coverage";

/**
 * Development/demo seed. Every business record is flagged is_sample so it can
 * be purged (Settings → Data → Remove sample data) before going live.
 * Operational history is generated through the real services so totals,
 * ledgers and statuses stay consistent.
 */

import { DEMO_PASSWORD, DEMO_USERS } from "./demo-accounts";
export { DEMO_PASSWORD, DEMO_USERS };

const HOURS_MAIN = { "0": null, "1": { open: "08:00", close: "18:00" }, "2": { open: "08:00", close: "18:00" }, "3": { open: "08:00", close: "18:00" }, "4": { open: "08:00", close: "18:00" }, "5": { open: "08:00", close: "18:00" }, "6": { open: "09:00", close: "15:00" } };
const HOURS_NORTH = { "0": null, "1": null, "2": { open: "09:00", close: "17:00" }, "3": { open: "09:00", close: "17:00" }, "4": { open: "09:00", close: "17:00" }, "5": { open: "09:00", close: "17:00" }, "6": { open: "09:00", close: "17:00" } };

const PRICES: Record<string, Record<CoverageKey, number>> = {
  coupe: { front_two: 9900, rear_sides: 8900, rear_windshield: 8900, windshield: 19900, sun_strip: 3900, sunroof: 4900, panoramic_roof: 12900 },
  sedan: { front_two: 9900, rear_sides: 11900, rear_windshield: 9900, windshield: 21900, sun_strip: 3900, sunroof: 5900, panoramic_roof: 14900 },
  hatchback: { front_two: 9900, rear_sides: 11900, rear_windshield: 8900, windshield: 21900, sun_strip: 3900, sunroof: 5900, panoramic_roof: 14900 },
  suv: { front_two: 10900, rear_sides: 15900, rear_windshield: 10900, windshield: 22900, sun_strip: 3900, sunroof: 5900, panoramic_roof: 16900 },
  truck: { front_two: 10900, rear_sides: 11900, rear_windshield: 6900, windshield: 22900, sun_strip: 3900, sunroof: 5900, panoramic_roof: 14900 },
  van: { front_two: 11900, rear_sides: 19900, rear_windshield: 11900, windshield: 24900, sun_strip: 3900, sunroof: 6900, panoramic_roof: 17900 },
};
const REMOVAL: Record<CoverageKey, number> = { front_two: 6000, rear_sides: 6000, rear_windshield: 9000, windshield: 5000, sun_strip: 2500, sunroof: 4000, panoramic_roof: 8000 };
const LABOR: Record<CoverageKey, number> = { front_two: 45, rear_sides: 60, rear_windshield: 60, windshield: 75, sun_strip: 20, sunroof: 30, panoramic_roof: 75 };

const FIRST = ["Ashley", "Brandon", "Carmen", "Derek", "Elena", "Frank", "Gabriela", "Hector", "Isabel", "Jason", "Kayla", "Luis", "Megan", "Nathan", "Olivia", "Pedro", "Quinn", "Rachel", "Steven", "Tanya", "Victor", "Whitney", "Xavier", "Yesenia", "Zach", "Amber", "Brian", "Crystal"];
const LAST = ["Turner", "Hughes", "Delgado", "Foster", "Vasquez", "Morrison", "Silva", "Ortiz", "Nguyen", "Bennett", "Coleman", "Herrera", "Price", "Simmons", "Ramos", "Castillo", "Fisher", "Holt", "Jennings", "Kim", "Lawson", "Medina", "Norris", "Owens", "Patterson", "Reed", "Sanders", "Tate"];
const CARS: { year: number; make: string; model: string; cls: string; color: string }[] = [
  { year: 2024, make: "Toyota", model: "Camry", cls: "sedan", color: "Midnight Black" },
  { year: 2023, make: "Ford", model: "F-150", cls: "truck", color: "Oxford White" },
  { year: 2025, make: "Tesla", model: "Model Y", cls: "suv", color: "Pearl White" },
  { year: 2022, make: "Honda", model: "Civic", cls: "sedan", color: "Sonic Gray" },
  { year: 2024, make: "Chevrolet", model: "Tahoe", cls: "suv", color: "Black" },
  { year: 2021, make: "BMW", model: "M4", cls: "coupe", color: "Isle of Man Green" },
  { year: 2023, make: "Ram", model: "1500", cls: "truck", color: "Granite Crystal" },
  { year: 2024, make: "Hyundai", model: "Ioniq 5", cls: "hatchback", color: "Digital Teal" },
  { year: 2022, make: "Jeep", model: "Grand Cherokee", cls: "suv", color: "Velvet Red" },
  { year: 2025, make: "Toyota", model: "Tacoma", cls: "truck", color: "Ice Cap" },
  { year: 2023, make: "Kia", model: "Telluride", cls: "suv", color: "Gravity Gray" },
  { year: 2024, make: "Honda", model: "Odyssey", cls: "van", color: "Platinum White" },
  { year: 2022, make: "Ford", model: "Mustang", cls: "coupe", color: "Race Red" },
  { year: 2023, make: "Lexus", model: "RX 350", cls: "suv", color: "Eminent White" },
];

type Ctx = { orgId: string; ownerId: string; loc: Record<string, typeof t.locations.$inferSelect>; users: Record<string, string>; bays: Record<string, string[]>; installers: Record<string, string[]> };

export async function ensureDemoSeed(db: Db) {
  const [existing] = await db.select({ id: t.organizations.id }).from(t.organizations).limit(1);
  if (existing) return false;
  console.log("[seed] Creating demo organization…");
  await seedDemo(db);
  console.log("[seed] Done.");
  return true;
}

export async function seedDemo(db: Db) {
  const [org] = await db.insert(t.organizations).values({ name: "TINT it", legalName: "", slug: "tint-it", isDemo: true }).returning();
  const orgId = org.id;

  await writeSetting(db, orgId, "company", {
    name: "TINT it",
    tagline: "Precision window tint for cars, homes and businesses.",
    phone: "(512) 555-0148",
    smsPhone: "(512) 555-0148",
    email: "hello@tintit.example",
    serviceAreaSummary: "Sample service area — set yours in Settings → Company.",
  });
  await writeSetting(db, orgId, "policies", { ...POLICIES, cancellationHours: 24 });
  await writeSetting(db, orgId, "pricing", {});
  await writeSetting(db, orgId, "onboarding", { completedSteps: ["identity", "branding", "locations", "services", "films", "pricing"] });

  const [main] = await db
    .insert(t.locations)
    .values({ orgId, name: "Main Studio", slug: "main-studio", addressLine1: "2400 Sample Blvd", city: "Austin", state: "TX", postalCode: "78701", phone: "(512) 555-0148", email: "main@tintit.example", timezone: "America/Chicago", hours: HOURS_MAIN, taxRateBps: 825, latitude: 30.2672, longitude: -97.7431, description: "Our flagship studio with three climate-controlled install bays.", isSample: true })
    .returning();
  const [north] = await db
    .insert(t.locations)
    .values({ orgId, name: "North Studio", slug: "north-studio", addressLine1: "8800 Example Pkwy", city: "Round Rock", state: "TX", postalCode: "78664", phone: "(512) 555-0190", email: "north@tintit.example", timezone: "America/Chicago", hours: HOURS_NORTH, taxRateBps: 825, latitude: 30.5083, longitude: -97.6789, description: "Two-bay satellite studio.", isSample: true })
    .returning();
  const loc = { main, north };

  for (const r of DEFAULT_ROLES) await db.insert(t.roles).values({ orgId, key: r.key, name: r.name, description: r.description, permissions: r.permissions, isSystem: true, allLocations: r.allLocations });

  const bays: Record<string, string[]> = { main: [], north: [] };
  for (const [i, name] of ["Bay 1", "Bay 2", "Bay 3"].entries()) bays.main.push((await db.insert(t.installationBays).values({ orgId, locationId: main.id, name, capabilities: ["automotive", "windshield"], position: i }).returning())[0].id);
  for (const [i, name] of ["Bay A", "Bay B"].entries()) bays.north.push((await db.insert(t.installationBays).values({ orgId, locationId: north.id, name, capabilities: ["automotive"], position: i }).returning())[0].id);

  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const users: Record<string, string> = {};
  const installers: Record<string, string[]> = { main: [], north: [] };
  const colors = ["#F5C400", "#38BDF8", "#A78BFA", "#34D399", "#F87171", "#FB923C", "#22D3EE", "#E879F9", "#FACC15", "#4ADE80", "#60A5FA"];
  for (const [i, u] of DEMO_USERS.entries()) {
    const [row] = await db.insert(t.users).values({ orgId, email: u.email, name: u.name, roleKey: u.role, passwordHash: hash, kind: "staff", isSample: true }).returning();
    users[u.email] = row.id;
    for (const l of u.locations) await db.insert(t.locationMemberships).values({ userId: row.id, locationId: loc[l].id });
    await db.insert(t.employeeProfiles).values({
      userId: row.id,
      orgId,
      title: u.title,
      department: u.role === "installer" ? "production" : u.role === "sales" ? "sales" : "office",
      hourlyCostCents: u.cost,
      isInstaller: u.installer,
      skills: u.installer ? (u.email === "installer@tintit.example" ? ["automotive", "windshield", "architectural", "removal"] : ["automotive", "removal", "architectural"]) : [],
      workingHours: u.locations[0] === "north" ? HOURS_NORTH : HOURS_MAIN,
      commission: u.role === "sales" ? { salesBps: 500, installBps: 0, flatPerJobCents: 0 } : u.installer ? { salesBps: 0, installBps: 0, flatPerJobCents: 2500 } : { salesBps: 0, installBps: 0, flatPerJobCents: 0 },
      color: colors[i % colors.length],
      hireDate: "2024-03-01",
      certifications: u.installer ? [{ name: "Add verified certifications here", issuer: "" }] : [],
    });
    if (u.installer) installers[u.locations[0]].push(row.id);
  }
  const ctx: Ctx = { orgId, ownerId: users["owner@tintit.example"], loc, users, bays, installers };

  await seedCatalog(db, ctx);
  await seedOperationsConfig(db, ctx);
  await seedCms(db, ctx);
  await seedHistory(db, ctx);
  await seedAutomations(db, ctx);
}

async function seedCatalog(db: Db, ctx: Ctx) {
  const { orgId } = ctx;
  const cats: Record<string, string> = {};
  for (const [i, c] of [
    ["automotive", "Automotive"],
    ["residential", "Residential"],
    ["commercial", "Commercial"],
    ["addon", "Add-ons & optional services"],
  ].entries())
    cats[c[0]] = (await db.insert(t.serviceCategories).values({ orgId, key: c[0], name: c[1], position: i }).returning())[0].id;

  const svc = (category: string, name: string, slug: string, mode: "automotive" | "architectural" | "flat" | "quote", extra: Partial<typeof t.services.$inferInsert> = {}) =>
    db.insert(t.services).values({ orgId, categoryId: cats[category], name, slug, pricingMode: mode, ...extra });
  let p = 0;
  await svc("automotive", "Automotive window tint", "automotive-window-tint", "automotive", { shortDescription: "Full vehicle, front two, back glass and roof glass.", durationMin: 180, position: p++, requiredSkill: "automotive" });
  await svc("automotive", "Ceramic window tint", "ceramic-window-tint", "automotive", { shortDescription: "Heat-focused ceramic film.", durationMin: 180, position: p++ });
  await svc("automotive", "Carbon window tint", "carbon-window-tint", "automotive", { shortDescription: "Matte, color-stable carbon film.", durationMin: 180, position: p++ });
  await svc("automotive", "Windshield tint & sun strips", "windshield-tint", "automotive", { shortDescription: "Clear windshield film or visor strip where permitted.", durationMin: 90, position: p++, requiredSkill: "windshield" });
  await svc("automotive", "Tint removal", "tint-removal", "automotive", { shortDescription: "Remove old or failing film.", durationMin: 90, position: p++ });
  await svc("automotive", "Fleet & dealership tint", "fleet-dealership", "quote", { shortDescription: "Account pricing and bulk scheduling.", position: p++ });
  await svc("residential", "Residential solar control film", "residential-window-tint", "architectural", { shortDescription: "Reduce heat, glare and fading at home.", durationMin: 240, position: p++, requiredSkill: "architectural" });
  await svc("residential", "Privacy & decorative film", "privacy-decorative-film", "architectural", { shortDescription: "Frosted and patterned film.", durationMin: 180, position: p++ });
  await svc("residential", "Safety & security film", "security-film", "architectural", { shortDescription: "Helps hold broken glass together.", durationMin: 240, position: p++ });
  await svc("commercial", "Commercial & office window film", "commercial-window-tint", "architectural", { shortDescription: "Offices, storefronts and multi-site projects.", durationMin: 480, position: p++ });
  await svc("commercial", "Anti-graffiti film", "anti-graffiti-film", "architectural", { shortDescription: "Sacrificial protective film.", durationMin: 240, position: p++ });
  await svc("addon", "Headlight protection film", "headlight-protection", "flat", { shortDescription: "Clear film for headlight lenses.", flatPriceCents: 8900, durationMin: 30, position: p++ });
  await svc("addon", "Interior glass deep clean", "interior-glass-clean", "flat", { shortDescription: "Full interior glass detail.", flatPriceCents: 2500, durationMin: 15, position: p++ });
  await svc("addon", "Paint protection film", "paint-protection-film", "quote", { shortDescription: "Optional — enable when offered.", isEnabled: false, showOnWebsite: false, position: p++ });
  await svc("addon", "Ceramic coating", "ceramic-coating", "quote", { shortDescription: "Optional — enable when offered.", isEnabled: false, showOnWebsite: false, position: p++ });

  const [supplier] = await db.insert(t.suppliers).values({ orgId, name: "Sample Film Distribution", contactName: "Order desk", email: "orders@supplier.example", phone: "(512) 555-0177", paymentTerms: "Net 30", leadTimeDays: 4, minOrderCents: 25000, isSample: true, notes: "Placeholder supplier — replace with your distributor." }).returning();
  const [supplier2] = await db.insert(t.suppliers).values({ orgId, name: "Sample Tool & Chemical Co.", email: "sales@tools.example", paymentTerms: "Card on order", leadTimeDays: 3, isSample: true }).returning();
  const [mfr] = await db.insert(t.filmManufacturers).values({ orgId, name: "Sample Film Co. (placeholder)", isVerifiedPartner: false, isSample: true, notes: "Replace with the film brands you actually install. Specs stay hidden until verified." }).returning();

  const film = (v: Partial<typeof t.filmProducts.$inferInsert> & { name: string; technology: (typeof t.filmProducts.$inferInsert)["technology"] }) =>
    db.insert(t.filmProducts).values({ orgId, manufacturerId: mfr.id, supplierId: supplier.id, isSample: true, specVerified: false, ...v }).returning().then((r) => r[0]);
  const carbon = await film({ name: "Carbon Series", series: "Carbon", technology: "carbon", application: "automotive", tier: "good", vltOptions: [5, 15, 20, 35, 50], rollWidthsIn: [40, 60], rollLengthFt: 100, costPerLinearFtCents: 110, priceAdjustBps: 0, warrantyMonths: 60, warrantyLabel: "5-year limited warranty (sample terms)", sku: "FLM-CB", description: "Matte carbon film with a clean, factory look.", position: 1 });
  const ceramic = await film({ name: "Ceramic Series", series: "Ceramic", technology: "ceramic", application: "automotive", tier: "better", vltOptions: [5, 15, 20, 35, 50, 70], rollWidthsIn: [40, 60], rollLengthFt: 100, costPerLinearFtCents: 240, priceAdjustBps: 4000, warrantyMonths: 120, warrantyLabel: "10-year limited warranty (sample terms)", sku: "FLM-CR", description: "Non-metallic ceramic film focused on infrared heat.", position: 2 });
  const ir = await film({ name: "IR Ceramic Series", series: "IR Ceramic", technology: "ir_ceramic", application: "automotive", tier: "best", vltOptions: [5, 15, 20, 35, 50, 70], rollWidthsIn: [40, 60], rollLengthFt: 100, costPerLinearFtCents: 360, priceAdjustBps: 8000, warrantyMonths: null, warrantyLabel: "Limited lifetime warranty (sample terms)", sku: "FLM-IR", description: "Premium ceramic construction for maximum infrared rejection.", position: 3 });
  const solar = await film({ name: "Solar Control 35", series: "Solar", technology: "solar", application: "architectural", vltOptions: [35], rollWidthsIn: [48, 60, 72], rollLengthFt: 100, costPerLinearFtCents: 320, warrantyMonths: 120, warrantyLabel: "10-year residential (sample terms)", sku: "ARC-SC35", position: 4 });
  const frost = await film({ name: "Privacy Frost", series: "Decorative", technology: "privacy", application: "architectural", vltOptions: [], rollWidthsIn: [48, 60], rollLengthFt: 100, costPerLinearFtCents: 410, warrantyMonths: 60, warrantyLabel: "5-year (sample terms)", sku: "ARC-FROST", position: 5 });
  const security = await film({ name: "Safety & Security 8 mil", series: "Security", technology: "security", application: "architectural", vltOptions: [], rollWidthsIn: [48, 60, 72], rollLengthFt: 100, costPerLinearFtCents: 650, warrantyMonths: 120, warrantyLabel: "10-year (sample terms)", sku: "ARC-SEC8", position: 6 });

  const classes: Record<string, string> = {};
  for (const [i, c] of [
    { key: "coupe", name: "Coupe / 2-door", surcharge: 0, mult: 100, review: false },
    { key: "sedan", name: "Sedan", surcharge: 0, mult: 100, review: false },
    { key: "hatchback", name: "Hatchback / wagon", surcharge: 0, mult: 100, review: false },
    { key: "suv", name: "SUV / crossover", surcharge: 0, mult: 110, review: false },
    { key: "truck", name: "Pickup truck", surcharge: 0, mult: 100, review: false },
    { key: "van", name: "Van / minivan", surcharge: 2500, mult: 120, review: false },
    { key: "exotic", name: "Exotic / specialty", surcharge: 0, mult: 150, review: true },
    { key: "commercial", name: "Commercial vehicle", surcharge: 0, mult: 150, review: true },
  ].entries()) {
    const [row] = await db.insert(t.vehicleClasses).values({ orgId, key: c.key, name: c.name, complexitySurchargeCents: c.surcharge, durationMultiplierPct: c.mult, requiresManualReview: c.review, position: i }).returning();
    classes[c.key] = row.id;
    const prices = PRICES[c.key];
    if (prices) for (const k of Object.keys(prices) as CoverageKey[]) await db.insert(t.coveragePrices).values({ orgId, vehicleClassId: row.id, coverageKey: k, priceCents: prices[k], removalPriceCents: REMOVAL[k], laborMinutes: LABOR[k] });
  }
  // Location-specific override example: North Studio charges slightly more for SUV rear sides.
  await db.insert(t.coveragePrices).values({ orgId, locationId: ctx.loc.north.id, vehicleClassId: classes.suv, coverageKey: "rear_sides", priceCents: 16900, removalPriceCents: 6000, laborMinutes: 60 });
  await db.insert(t.vehicleClassOverrides).values({ orgId, make: "Tesla", model: "Model Y", vehicleClassId: classes.suv, note: "Large rear glass — priced as SUV" });

  await db.insert(t.packages).values([
    { orgId, name: "Full Vehicle", slug: "full-vehicle", description: "All side windows and the back glass.", coverageKeys: ["front_two", "rear_sides", "rear_windshield"], discountCents: 3000, isFeatured: true, position: 1 },
    { orgId, name: "Front Two", slug: "front-two", description: "Match your front windows to the factory privacy glass.", coverageKeys: ["front_two"], discountCents: 0, position: 2 },
    { orgId, name: "Full Vehicle + Windshield", slug: "full-plus-windshield", description: "Everything, including a clear heat-rejecting windshield film.", coverageKeys: ["front_two", "rear_sides", "rear_windshield", "windshield"], discountCents: 6000, isFeatured: true, position: 3 },
  ]);
  await db.insert(t.discounts).values([
    { orgId, code: "WELCOME10", name: "10% off first install", kind: "percent", value: 1000, minSubtotalCents: 20000, isActive: true },
    { orgId, code: "SUMMER25", name: "$25 off summer special", kind: "fixed", value: 2500, minSubtotalCents: 15000, isActive: false },
  ]);

  // Inventory items and starting rolls.
  const item = (v: Partial<typeof t.inventoryItems.$inferInsert> & { name: string; sku: string; kind: (typeof t.inventoryItems.$inferInsert)["kind"]; unit: (typeof t.inventoryItems.$inferInsert)["unit"] }) =>
    db.insert(t.inventoryItems).values({ orgId, isSample: true, ...v }).returning().then((r) => r[0]);
  const items = {
    carbon: await item({ name: "Carbon Series 60\" roll", sku: "ROLL-CB-60", kind: "film", unit: "ft", filmProductId: carbon.id, supplierId: supplier.id, unitCostCents: 110, reorderPoint: 120, reorderQty: 200 }),
    ceramic: await item({ name: "Ceramic Series 60\" roll", sku: "ROLL-CR-60", kind: "film", unit: "ft", filmProductId: ceramic.id, supplierId: supplier.id, unitCostCents: 240, reorderPoint: 120, reorderQty: 200 }),
    ir: await item({ name: "IR Ceramic Series 60\" roll", sku: "ROLL-IR-60", kind: "film", unit: "ft", filmProductId: ir.id, supplierId: supplier.id, unitCostCents: 360, reorderPoint: 100, reorderQty: 200 }),
    solar: await item({ name: "Solar Control 35 72\" roll", sku: "ROLL-SC35-72", kind: "film", unit: "ft", filmProductId: solar.id, supplierId: supplier.id, unitCostCents: 320, reorderPoint: 60, reorderQty: 100 }),
    frost: await item({ name: "Privacy Frost 60\" roll", sku: "ROLL-FROST-60", kind: "film", unit: "ft", filmProductId: frost.id, supplierId: supplier.id, unitCostCents: 410, reorderPoint: 40, reorderQty: 100 }),
    security: await item({ name: "Security 8 mil 60\" roll", sku: "ROLL-SEC8-60", kind: "film", unit: "ft", filmProductId: security.id, supplierId: supplier.id, unitCostCents: 650, reorderPoint: 40, reorderQty: 100 }),
    blades: await item({ name: "Snap-off blades (box of 100)", sku: "TL-BLADE", kind: "consumable", unit: "box", supplierId: supplier2.id, unitCostCents: 1800, reorderPoint: 3, reorderQty: 10 }),
    solution: await item({ name: "Slip solution concentrate", sku: "CH-SLIP", kind: "chemical", unit: "oz", supplierId: supplier2.id, unitCostCents: 40, reorderPoint: 64, reorderQty: 256 }),
    squeegee: await item({ name: "Hard card squeegee", sku: "TL-SQG", kind: "tool", unit: "each", supplierId: supplier2.id, unitCostCents: 650, reorderPoint: 6, reorderQty: 12 }),
    towels: await item({ name: "Lint-free towels (pack)", sku: "CS-TOWEL", kind: "consumable", unit: "box", supplierId: supplier2.id, unitCostCents: 2200, reorderPoint: 4, reorderQty: 10 }),
  };
  const [rackA] = await db.insert(t.stockLocations).values({ orgId, locationId: ctx.loc.main.id, name: "Film rack A" }).returning();
  const [rackN] = await db.insert(t.stockLocations).values({ orgId, locationId: ctx.loc.north.id, name: "North film rack" }).returning();
  let rollNo = 100;
  const addRoll = async (it: typeof items.carbon, l: "main" | "north", lengthFt: number, lot: string) => {
    const [roll] = await db
      .insert(t.filmRolls)
      .values({ orgId, locationId: ctx.loc[l].id, itemId: it.id, stockLocationId: l === "main" ? rackA.id : rackN.id, code: `R-${++rollNo}`, widthIn: it.sku.includes("72") ? 72 : 60, originalLengthFt: lengthFt, remainingFt: lengthFt, lotNumber: lot, supplierId: supplier.id, purchaseDate: addDaysToKey(zonedDateKey(new Date(), "America/Chicago"), -75), costCents: it.unitCostCents * lengthFt, isSample: true })
      .returning();
    await db.insert(t.inventoryTransactions).values({ orgId, locationId: ctx.loc[l].id, itemId: it.id, rollId: roll.id, type: "receive", quantity: lengthFt, unitCostCents: it.unitCostCents, totalCostCents: it.unitCostCents * lengthFt, reason: "Opening balance (sample)", createdAt: new Date(Date.now() - 75 * 86400_000) });
    return roll;
  };
  await addRoll(items.carbon, "main", 100, "LOT-CB-2411");
  await addRoll(items.carbon, "main", 100, "LOT-CB-2412");
  await addRoll(items.ceramic, "main", 100, "LOT-CR-2410");
  await addRoll(items.ceramic, "main", 100, "LOT-CR-2411");
  await addRoll(items.ir, "main", 100, "LOT-IR-2409");
  await addRoll(items.solar, "main", 100, "LOT-SC-2408");
  await addRoll(items.frost, "main", 50, "LOT-FR-2407");
  await addRoll(items.security, "main", 50, "LOT-SE-2406");
  await addRoll(items.carbon, "north", 100, "LOT-CB-2412");
  await addRoll(items.ceramic, "north", 60, "LOT-CR-2411");
  for (const [it, qty] of [
    [items.blades, 8],
    [items.solution, 320],
    [items.squeegee, 14],
    [items.towels, 3],
  ] as const) {
    await db.insert(t.inventoryTransactions).values({ orgId, locationId: ctx.loc.main.id, itemId: it.id, type: "receive", quantity: qty, unitCostCents: it.unitCostCents, totalCostCents: it.unitCostCents * qty, reason: "Opening balance (sample)" });
  }
  await db.insert(t.inventoryTransactions).values({ orgId, locationId: ctx.loc.north.id, itemId: items.blades.id, type: "receive", quantity: 2, unitCostCents: items.blades.unitCostCents, totalCostCents: items.blades.unitCostCents * 2, reason: "Opening balance (sample)" });

  // A purchase order awaiting approval.
  const [po] = await db.insert(t.purchaseOrders).values({ orgId, locationId: ctx.loc.main.id, number: "PO-1001", supplierId: supplier.id, status: "pending_approval", expectedOn: addDaysToKey(zonedDateKey(new Date(), "America/Chicago"), 5), subtotalCents: 2 * 100 * 360 + 100 * 110, createdBy: ctx.users["inventory@tintit.example"], isSample: true, notes: "Restock IR ceramic before the summer rush." }).returning();
  await db.insert(t.purchaseOrderItems).values([
    { purchaseOrderId: po.id, itemId: items.ir.id, description: "IR Ceramic Series 60\" × 100 ft", quantityOrdered: 200, unitCostCents: 360, rollWidthIn: 60, rollLengthFt: 100 },
    { purchaseOrderId: po.id, itemId: items.carbon.id, description: "Carbon Series 60\" × 100 ft", quantityOrdered: 100, unitCostCents: 110, rollWidthIn: 60, rollLengthFt: 100 },
  ]);
  await db.insert(t.numberSequences).values({ orgId, key: "purchase_order", prefix: "PO-", nextValue: 1002 }).onConflictDoNothing();

  for (const name of ["Film & materials", "Labor (subcontract)", "Rent", "Utilities", "Marketing", "Equipment", "Software", "Insurance", "Vehicle & travel", "Merchant fees", "Other"]) {
    await db.insert(t.expenseCategories).values({ orgId, name });
  }
}

async function seedOperationsConfig(db: Db, ctx: Ctx) {
  await seedBaseConfig(db, ctx.orgId);
  await db.insert(t.serviceAreas).values([
    { orgId: ctx.orgId, locationId: ctx.loc.main.id, name: "Austin", slug: "austin", description: "Sample service area — write unique, accurate content before publishing.", isPublished: false },
    { orgId: ctx.orgId, locationId: ctx.loc.north.id, name: "Round Rock", slug: "round-rock", description: "Sample service area — write unique, accurate content before publishing.", isPublished: false },
  ]);
  await db.insert(t.tintLawGuidance).values({ orgId: ctx.orgId, jurisdiction: "Texas", summary: "Add verified VLT limits, windshield rules, medical exemption notes and the source before publishing.", status: "draft" });
}

/** Configuration every new business needs (no sample business data). */
export async function seedBaseConfig(db: DbOrTx, orgId: string) {
  const stages: [string, string, number, "open" | "won" | "lost"][] = [
    ["new", "New lead", 10, "open"],
    ["contact_attempted", "Contact attempted", 15, "open"],
    ["contacted", "Contacted", 20, "open"],
    ["qualified", "Qualified", 30, "open"],
    ["site_inspection", "Site inspection required", 35, "open"],
    ["estimate_needed", "Estimate needed", 40, "open"],
    ["estimate_sent", "Estimate sent", 50, "open"],
    ["follow_up", "Follow-up", 45, "open"],
    ["estimate_accepted", "Estimate accepted", 75, "open"],
    ["deposit_requested", "Deposit requested", 80, "open"],
    ["deposit_paid", "Deposit paid", 90, "open"],
    ["scheduled", "Scheduled", 95, "open"],
    ["won", "Won", 100, "won"],
    ["lost", "Lost", 0, "lost"],
    ["nurture", "Long-term nurture", 5, "open"],
  ];
  for (const [i, [key, name, prob, kind]] of stages.entries()) await db.insert(t.pipelineStages).values({ orgId, key, name, position: i, probability: prob, kind });

  await db.insert(t.inspectionTemplates).values([
    {
      orgId,
      name: "Automotive quality inspection",
      kind: "qc",
      appliesTo: "automotive",
      items: [
        { key: "correct_film", label: "Correct film installed", required: true },
        { key: "correct_shade", label: "Correct shade installed", required: true },
        { key: "all_windows", label: "All required windows completed", required: true },
        { key: "clean_edges", label: "Clean, consistent edges", required: true },
        { key: "contamination", label: "No visible contamination", required: true },
        { key: "creases", label: "No creases or fingers", required: true },
        { key: "damage", label: "No damage to vehicle or glass", required: true },
        { key: "cleanliness", label: "Vehicle interior clean", required: true },
        { key: "photos", label: "Completion photos uploaded", required: false },
        { key: "instructions", label: "Aftercare instructions prepared", required: true },
        { key: "warranty", label: "Warranty information prepared", required: true },
      ],
    },
    {
      orgId,
      name: "Architectural quality inspection",
      kind: "qc",
      appliesTo: "architectural",
      items: [
        { key: "correct_film", label: "Correct film installed", required: true },
        { key: "surfaces", label: "Correct glass surfaces", required: true },
        { key: "complete", label: "Installation complete per proposal", required: true },
        { key: "orientation", label: "Film orientation correct (where applicable)", required: false },
        { key: "edges", label: "Edges inspected", required: true },
        { key: "site", label: "Site clean", required: true },
        { key: "photos", label: "Project photos uploaded", required: false },
        { key: "walkthrough", label: "Customer walkthrough completed", required: true },
      ],
    },
    { orgId, name: "Automotive check-in", kind: "checkin", appliesTo: "automotive", items: [] },
    { orgId, name: "Architectural site check-in", kind: "checkin", appliesTo: "architectural", items: [] },
  ]);

  const tpl = (key: string, name: string, channel: "email" | "sms", body: string, subject?: string, category: "transactional" | "marketing" = "transactional") =>
    db.insert(t.messageTemplates).values({ orgId, key, name, channel, body, subject: subject ?? null, category });
  await tpl("lead_ack", "New lead acknowledgment", "sms", "Hi {{firstName}}, thanks for contacting {{companyName}}! We received your request and will reach out shortly. Questions? Call {{companyPhone}}.");
  await tpl("lead_ack", "New lead acknowledgment", "email", "Hi {{firstName}},\n\nThanks for contacting {{companyName}}. We received your request and a team member will follow up shortly.\n\nYou can also get an instant price anytime: {{quoteUrl}}", "We received your request");
  await tpl("estimate_sent", "Estimate sent", "sms", "Hi {{firstName}}, your {{companyName}} estimate {{estimateNumber}} is ready: {{estimateUrl}}");
  await tpl("estimate_sent", "Estimate sent", "email", "Hi {{firstName}},\n\nYour estimate {{estimateNumber}} is ready to review. You can compare options, approve online and book your appointment here:\n\n{{estimateUrl}}", "Your estimate {{estimateNumber}}");
  await tpl("estimate_followup", "Estimate follow-up", "sms", "Hi {{firstName}}, just checking in on estimate {{estimateNumber}}. Happy to answer questions — you can approve and book here: {{estimateUrl}}");
  await tpl("booking_confirmed", "Booking confirmed", "sms", "You're booked at {{companyName}} {{locationName}} on {{appointmentTime}}. Manage your booking: {{manageUrl}}");
  await tpl("booking_confirmed", "Booking confirmed", "email", "Hi {{firstName}},\n\nYour appointment is confirmed for {{appointmentTime}} at {{locationName}} ({{locationAddress}}).\n\nNeed to reschedule? {{manageUrl}}", "Appointment confirmed");
  await tpl("appointment_reminder", "Appointment reminder", "sms", "Reminder: your tint appointment at {{locationName}} is {{appointmentTime}}. Please remove items from door pockets. Reschedule: {{manageUrl}}");
  await tpl("appointment_reminder", "Appointment reminder", "email", "Hi {{firstName}},\n\nA reminder that your appointment is {{appointmentTime}} at {{locationName}}.\n\nBefore you arrive: please remove items from door pockets and the rear deck.\n\nReschedule or cancel: {{manageUrl}}", "Appointment reminder");
  await tpl("checked_in", "Checked in", "sms", "Thanks {{firstName}} — your vehicle is checked in. We'll text you when it's ready.");
  await tpl("job_complete", "Ready for pickup", "sms", "Good news {{firstName}}! Your {{vehicle}} is ready for pickup at {{locationName}}. Balance due: {{balanceDue}}. Pay online: {{payUrl}}");
  await tpl("job_complete", "Ready for pickup", "email", "Hi {{firstName}},\n\nYour {{vehicle}} is ready for pickup.\n\nBalance due: {{balanceDue}}. Pay online: {{payUrl}}", "Your vehicle is ready");
  await tpl("receipt", "Payment receipt + aftercare", "email", "Hi {{firstName}},\n\nThank you! We received your payment for invoice {{invoiceNumber}}.\n\nAftercare: {{aftercare}}\n\nYour customer portal: {{portalUrl}}", "Receipt for {{invoiceNumber}}");
  await tpl("warranty_delivered", "Warranty certificate", "email", "Hi {{firstName}},\n\nYour warranty certificate {{warrantyNumber}} is ready: {{warrantyUrl}}\n\nKeep this link — it's also in your customer portal.", "Your warranty certificate");
  await tpl("review_request", "Review invitation", "sms", "Thanks for choosing {{companyName}}, {{firstName}}! If you have a minute, we'd appreciate a review: {{reviewUrl}}");
  await tpl("review_request", "Review invitation", "email", "Hi {{firstName}},\n\nThank you for choosing {{companyName}}. We'd appreciate an honest review of your experience:\n\n{{reviewUrl}}", "How did we do?");
  await tpl("invoice_overdue", "Invoice overdue", "email", "Hi {{firstName}},\n\nInvoice {{invoiceNumber}} has a balance of {{balanceDue}}. You can pay securely here: {{payUrl}}", "Invoice {{invoiceNumber}} reminder");
  await tpl("portal_login", "Portal sign-in link", "email", "Use this secure link to sign in to your {{companyName}} portal. It expires in 30 minutes.\n\n{{loginUrl}}", "Your sign-in link");
  await tpl("seasonal_promo", "Seasonal promotion", "email", "Hi {{firstName}},\n\nBeat the heat — use code {{code}} on your next tint install.\n\nGet a price: {{quoteUrl}}", "Beat the heat", "marketing");
  await tpl("reactivation", "Reactivation", "sms", "Hi {{firstName}}, it's {{companyName}}. Ready to tint another vehicle? Instant quote: {{quoteUrl}}", undefined, "marketing");

  await db.insert(t.featureFlags).values([
    { orgId, key: "public_assistant", enabled: true, description: "Website chat assistant (FAQ + quote routing)" },
    { orgId, key: "visualizer", enabled: true, description: "Tint shade visualizer" },
    { orgId, key: "partner_portal", enabled: true, description: "Dealer & fleet partner portal" },
    { orgId, key: "online_booking", enabled: true, description: "Customer self-booking" },
  ]);
  for (const provider of ["stripe", "resend", "twilio", "openai", "google_analytics", "google_maps", "quickbooks", "google_calendar", "nhtsa_vpic"]) {
    await db.insert(t.integrationConfigs).values({ orgId, provider, isEnabled: provider === "nhtsa_vpic", status: provider === "nhtsa_vpic" ? "connected" : "not_configured" });
  }
}

async function seedCms(db: Db, ctx: Ctx) {
  const { orgId } = ctx;
  for (const [i, p] of cmsPages().entries()) {
    const status = ("status" in p && p.status) || "published";
    await db.insert(t.cmsPages).values({
      orgId,
      slug: p.slug,
      title: p.title,
      kind: p.kind,
      status,
      seoTitle: p.seoTitle,
      seoDescription: p.seoDescription,
      sections: p.sections,
      publishedAt: status === "published" ? new Date() : null,
      requiresLegalReview: "requiresLegalReview" in p ? Boolean(p.requiresLegalReview) : false,
      navPosition: i,
    });
  }
  for (const [i, f] of FAQS.entries()) await db.insert(t.faqs).values({ orgId, ...f, position: i });
  for (const p of BLOG_POSTS) await db.insert(t.blogPosts).values({ orgId, ...p, authorName: "TINT it team", status: "published", publishedAt: new Date(Date.now() - 20 * 86400_000), isSample: true, seoDescription: p.excerpt });
  await db.insert(t.testimonials).values([
    { orgId, authorName: "Sample Customer A.", body: "Sample testimonial for layout preview. Replace with verified customer reviews before launch.", rating: 5, source: "sample", status: "approved", isSample: true },
    { orgId, authorName: "Sample Customer B.", body: "Sample testimonial. Approve real feedback from Reputation → Feedback to show it here.", rating: 5, source: "sample", status: "approved", isSample: true },
    { orgId, authorName: "Sample Customer C.", body: "Sample testimonial — the site labels these as samples until you replace them.", rating: 5, source: "sample", status: "approved", isSample: true },
  ]);
  const media = [
    { url: "/media/hero-car.jpg", alt: "Dark sedan with tinted windows under studio lighting", folder: "automotive" },
    { url: "/media/install-detail.jpg", alt: "Installer squeegeeing window film on a car door glass", folder: "automotive" },
    { url: "/media/residential.jpg", alt: "Living room with large windows and softened daylight", folder: "residential" },
    { url: "/media/commercial.jpg", alt: "Modern office storefront with tinted glass at dusk", folder: "commercial" },
  ];
  for (const m of media) await db.insert(t.mediaAssets).values({ orgId, ...m, filename: m.url.split("/").pop()!, mime: "image/jpeg", license: "AI-generated demo imagery — replace with licensed or company photography" });
  await db.insert(t.galleryItems).values([
    { orgId, title: "Sedan — Ceramic 20% (sample)", category: "automotive", imageUrl: "/media/hero-car.jpg", alt: "Sedan with dark ceramic tint", isSample: true, position: 1 },
    { orgId, title: "Door glass install (sample)", category: "automotive", imageUrl: "/media/install-detail.jpg", alt: "Film being applied to door glass", isSample: true, position: 2 },
    { orgId, title: "Living room solar film (sample)", category: "residential", imageUrl: "/media/residential.jpg", alt: "Residential windows with solar film", isSample: true, position: 3 },
    { orgId, title: "Storefront film (sample)", category: "commercial", imageUrl: "/media/commercial.jpg", alt: "Commercial storefront glass", isSample: true, position: 4 },
  ]);
  await db.insert(t.announcements).values({ orgId, message: "Now booking online — get an instant quote in under two minutes.", linkLabel: "Get a quote", linkUrl: "/quote", isActive: true });
  await db.insert(t.redirects).values({ orgId, fromPath: "/tint", toPath: "/automotive-window-tint", statusCode: 301 });
}

/* ───────────────────────────── Operational history ───────────────────────────── */

async function seedHistory(db: Db, ctx: Ctx) {
  const { orgId } = ctx;
  const { findOrCreateCustomer, captureLead } = await import("@/lib/services/customers");
  const { createAutomotiveEstimate, acceptEstimate, createArchitecturalEstimate } = await import("@/lib/services/estimates");
  const { applyVerifiedPayment } = await import("@/lib/services/billing");
  const { createAppointment } = await import("@/lib/services/booking");
  const { recordCheckIn, transitionJob, startQc, completeQc } = await import("@/lib/services/jobs");
  const { consumeForJob } = await import("@/lib/services/inventory");

  const tz = "America/Chicago";
  const today = zonedDateKey(new Date(), tz);
  const classes = Object.fromEntries((await db.select().from(t.vehicleClasses).where(eq(t.vehicleClasses.orgId, orgId))).map((c) => [c.key, c.id]));
  const films = await db.select().from(t.filmProducts).where(eq(t.filmProducts.orgId, orgId));
  const filmBy = (tech: string) => films.find((f) => f.technology === tech)!;
  const autoFilmIds = [filmBy("carbon").id, filmBy("ceramic").id, filmBy("ir_ceramic").id];
  const rolls = await db.select().from(t.filmRolls).where(eq(t.filmRolls.orgId, orgId));
  const owner = { orgId, userId: ctx.ownerId, canOverride: true };
  const salesReps = [ctx.users["sales@tintit.example"], ctx.users["sales2@tintit.example"]];
  const sources = ["instant_quote", "website", "google_ads", "referral", "phone", "instagram", "booking", "walk_in"];

  const mkCustomer = async (i: number, extra: Partial<Parameters<typeof findOrCreateCustomer>[2]> = {}) => {
    const first = FIRST[i % FIRST.length];
    const last = LAST[(i * 7) % LAST.length];
    const { customer } = await findOrCreateCustomer(
      db,
      orgId,
      { firstName: first, lastName: last, email: `${first}.${last}${i}@example.com`.toLowerCase(), phone: `512555${String(1000 + i).slice(-4)}`, leadSource: sources[i % sources.length], marketingEmailOptIn: i % 3 !== 0, marketingSmsOptIn: i % 4 === 0, locationId: i % 5 === 0 ? ctx.loc.north.id : ctx.loc.main.id, ...extra },
      { source: sources[i % sources.length] },
    );
    await db.update(t.customers).set({ isSample: true, assignedTo: salesReps[i % 2], createdAt: new Date(Date.now() - (90 - i * 2) * 86400_000) }).where(eq(t.customers.id, customer.id));
    return customer;
  };
  const mkVehicle = async (customerId: string, i: number) => {
    const car = CARS[i % CARS.length];
    const [v] = await db.insert(t.vehicles).values({ orgId, customerId, year: car.year, make: car.make, model: car.model, color: car.color, bodyStyle: car.cls, vehicleClassId: classes[car.cls], isSample: true }).returning();
    return { vehicle: v, cls: car.cls };
  };
  const coverageFor = (i: number): CoverageKey[] => (i % 4 === 0 ? ["front_two"] : i % 4 === 1 ? ["front_two", "rear_sides", "rear_windshield", "windshield"] : ["front_two", "rear_sides", "rear_windshield"]);

  const slotsUsed = new Map<string, number>();
  /** Runs a full automotive journey. stage controls how far it goes. */
  const journey = async (i: number, stage: "lead" | "sent" | "accepted" | "scheduled" | "in_production" | "completed", dayOffset: number) => {
    const customer = await mkCustomer(i);
    const { vehicle, cls } = await mkVehicle(customer.id, i);
    const locKey = customer.locationId === ctx.loc.north.id ? "north" : "main";
    const slotKey = `${dayOffset}:${locKey}`;
    const slot = slotsUsed.get(slotKey) ?? 0;
    if (["scheduled", "in_production", "completed"].includes(stage)) {
      if (slot >= ctx.installers[locKey].length * 2) return;
      slotsUsed.set(slotKey, slot + 1);
    }
    const locationId = ctx.loc[locKey].id;
    const vlt = [5, 15, 20, 35, 50][i % 5];
    const coverage = coverageFor(i);
    const { lead } = await captureLead(db, orgId, { customerId: customer.id, title: `${vehicle.year} ${vehicle.make} ${vehicle.model} tint`, serviceCategory: "automotive", source: customer.leadSource ?? "website", locationId, valueCents: 0 });
    await db.update(t.leads).set({ assignedTo: salesReps[i % 2], isSample: true }).where(eq(t.leads.id, lead.id));
    if (stage === "lead") {
      const stageKey = ["new", "contact_attempted", "contacted", "qualified", "estimate_needed", "nurture"][i % 6];
      await db.update(t.leads).set({ stageKey, valueCents: 30000 + (i % 5) * 9000, nextFollowUpAt: new Date(Date.now() + ((i % 4) - 1) * 86400_000), createdAt: new Date(Date.now() + dayOffset * 86400_000) }).where(eq(t.leads.id, lead.id));
      return;
    }
    const recFilm = autoFilmIds[(i % 3)];
    const { estimate } = await createAutomotiveEstimate(db, { orgId, userId: salesReps[i % 2] }, { customerId: customer.id, vehicleId: vehicle.id, leadId: lead.id, locationId, vehicleClassId: classes[cls], filmIds: autoFilmIds, recommendedFilmId: recFilm, quote: { coverage, removal: i % 6 === 0 ? ["rear_windshield"] : [], vlt }, source: i % 2 ? "instant_quote" : "staff" });
    await db.update(t.estimates).set({ isSample: true, status: "sent", sentAt: new Date(Date.now() + dayOffset * 86400_000), createdAt: new Date(Date.now() + (dayOffset - 1) * 86400_000) }).where(eq(t.estimates.id, estimate.id));
    await db.update(t.leads).set({ stageKey: "estimate_sent", valueCents: estimate.totalCents, estimateId: estimate.id, createdAt: new Date(Date.now() + (dayOffset - 2) * 86400_000) }).where(eq(t.leads.id, lead.id));
    if (stage === "sent") {
      if (i % 3 === 0) await db.update(t.estimates).set({ status: "viewed", viewedAt: new Date() }).where(eq(t.estimates.id, estimate.id));
      return;
    }
    const opts = await db.select().from(t.estimateOptions).where(eq(t.estimateOptions.estimateId, estimate.id));
    const chosen = opts.find((o) => o.filmProductId === recFilm) ?? opts[0];
    const name = `${customer.firstName} ${customer.lastName}`;
    const acc = await acceptEstimate(db, orgId, { estimateId: estimate.id, optionId: chosen.id, signerName: name, signerEmail: customer.email, signatureKind: "typed", signatureData: name, ip: "127.0.0.1", userAgent: "seed" });
    const jobId = acc.jobId!;
    await db.update(t.jobs).set({ isSample: true }).where(eq(t.jobs.id, jobId));
    if (acc.depositInvoiceId) await db.update(t.invoices).set({ isSample: true }).where(eq(t.invoices.id, acc.depositInvoiceId));
    if (stage === "accepted") return;

    if (acc.depositInvoiceId) {
      await applyVerifiedPayment(db, { orgId, invoiceId: acc.depositInvoiceId, amountCents: chosen.depositCents, provider: "manual", providerRef: null, idempotencyKey: `seed-dep-${jobId}`, method: "card", recordedBy: ctx.ownerId, notes: "Sample deposit" });
    }
    const dayKey = addDaysToKey(today, dayOffset);
    const bayList = ctx.bays[locKey];
    const techs = ctx.installers[locKey];
    const startHour = locKey === "north" ? 9 : 8;
    const startsAt = zonedToUtc(dayKey, `${String(startHour + Math.floor(slot / techs.length) * 5).padStart(2, "0")}:00`, tz);
    const appt = await createAppointment(db, orgId, { locationId, startsAt, durationMin: Math.max(90, chosen.durationMin), customerId: customer.id, vehicleId: vehicle.id, estimateId: estimate.id, jobId, leadId: lead.id, title: `${vehicle.year} ${vehicle.make} ${vehicle.model} — ${chosen.name}`, createdVia: "staff", depositCents: 0, bayId: bayList[slot % bayList.length], technicianId: techs[slot % techs.length] }, ctx.ownerId);
    await db.update(t.appointments).set({ isSample: true }).where(eq(t.appointments.id, appt.id));
    if (stage === "scheduled") return;

    const sig = `${customer.firstName} ${customer.lastName}`;
    await recordCheckIn(db, owner, jobId, { filmConfirmed: true, shadeConfirmed: true, signatureName: sig, signatureData: sig, existingTint: i % 6 === 0 ? "Old purple film on back glass" : "None", glassCondition: "Good", belongings: "Phone mount, sunglasses", odometer: String(12000 + i * 913), technicianId: techs[slot % techs.length], bayId: bayList[slot % bayList.length] });
    await transitionJob(db, owner, jobId, "ready_for_production");
    await transitionJob(db, owner, jobId, i % 6 === 0 ? "tint_removal" : "installation");
    if (i % 6 === 0) await transitionJob(db, owner, jobId, "installation");
    const [item] = chosen.filmProductId ? await db.select().from(t.inventoryItems).where(and(eq(t.inventoryItems.orgId, orgId), eq(t.inventoryItems.filmProductId, chosen.filmProductId))).limit(1) : [];
    const roll = item ? (await db.select().from(t.filmRolls).where(and(eq(t.filmRolls.itemId, item.id), eq(t.filmRolls.locationId, locationId), sql`${t.filmRolls.remainingFt} > 20`)).limit(1))[0] : null;
    if (item && roll) await consumeForJob(db, { orgId, jobId, itemId: item.id, rollId: roll.id, quantity: coverage.length > 1 ? 14 + (i % 4) : 5, waste: 1.5, userId: techs[slot % techs.length] });
    const start = new Date(startsAt.getTime() + 20 * 60000);
    const minutes = Math.max(60, chosen.durationMin - 15 + (i % 5) * 10);
    await db.insert(t.timeEntries).values({ orgId, jobId, userId: techs[slot % techs.length], startedAt: start, endedAt: addMinutes(start, minutes), minutes });
    if (stage === "in_production") {
      if (i % 2) {
        await startQc(db, owner, jobId);
      }
      return;
    }
    const qc = await startQc(db, owner, jobId);
    const qcItems = await db.select().from(t.inspectionItems).where(eq(t.inspectionItems.inspectionId, qc.id));
    await completeQc(db, owner, qc.id, Object.fromEntries(qcItems.map((q) => [q.id, { result: "pass" as const }])));
    await transitionJob(db, owner, jobId, "completed");
    const [final] = await db.select().from(t.invoices).where(and(eq(t.invoices.jobId, jobId), eq(t.invoices.kind, "final"))).limit(1);
    if (final) {
      await db.update(t.invoices).set({ isSample: true }).where(eq(t.invoices.id, final.id));
      const bal = final.totalCents - final.paidCents - final.creditedCents;
      if (bal > 0 && i % 7 !== 3) await applyVerifiedPayment(db, { orgId, invoiceId: final.id, amountCents: bal, provider: "manual", providerRef: null, idempotencyKey: `seed-final-${jobId}`, method: i % 3 === 0 ? "cash" : "terminal", recordedBy: ctx.ownerId, notes: "Sample payment" });
    }
    await transitionJob(db, owner, jobId, "delivered");
    // Backdate the journey so reports and charts have history.
    const done = addMinutes(startsAt, minutes + 40);
    await db.update(t.jobs).set({ completedAt: done, deliveredAt: addMinutes(done, 90), startedAt: start, createdAt: new Date(startsAt.getTime() - 5 * 86400_000) }).where(eq(t.jobs.id, jobId));
    await db.update(t.appointments).set({ status: "completed" }).where(eq(t.appointments.id, appt.id));
    await db.update(t.invoices).set({ issuedAt: done, createdAt: done, dueAt: done }).where(eq(t.invoices.jobId, jobId));
    await db.execute(sql`update payments set received_at = ${done.toISOString()}::timestamptz, created_at = ${done.toISOString()}::timestamptz where id in (select payment_id from payment_allocations pa join invoices i on i.id = pa.invoice_id where i.job_id = ${jobId})`);
    await db.update(t.warranties).set({ isSample: true, installedOn: zonedDateKey(done, tz) }).where(eq(t.warranties.jobId, jobId));
    await db.update(t.estimates).set({ acceptedAt: new Date(startsAt.getTime() - 6 * 86400_000) }).where(eq(t.estimates.id, estimate.id));
    await db.execute(sql`update inventory_transactions set created_at = ${done.toISOString()}::timestamptz where job_id = ${jobId}`);
    await db.execute(sql`update job_status_history set created_at = ${done.toISOString()}::timestamptz where job_id = ${jobId}`);
  };

  // Completed history over the last ~10 weeks (only weekdays the location is open).
  let i = 0;
  for (let d = -70; d <= -1; d += 3) {
    const key = addDaysToKey(today, d);
    const wd = new Date(`${key}T12:00:00Z`).getUTCDay();
    if (wd === 0 || wd === 1) continue;
    await journey(i++, "completed", d);
    if (d > -35) await journey(i++, "completed", d);
  }
  // Today / in production board.
  const nextOpen = (from: number) => {
    for (let d = from; d < from + 7; d++) {
      const wd = new Date(`${addDaysToKey(today, d)}T12:00:00Z`).getUTCDay();
      if (wd >= 2 && wd <= 6) return d;
    }
    return from;
  };
  await journey(i++, "in_production", 0);
  await journey(i++, "in_production", 0);
  await journey(i++, "in_production", 0);
  if (nextOpen(0) === 0) await journey(i++, "scheduled", 0);
  // Upcoming scheduled work.
  for (const off of [1, 2, 3, 5, 6, 8, 9]) {
    const d = nextOpen(off);
    await journey(i++, "scheduled", d);
    if (off % 2) await journey(i++, "scheduled", d);
  }
  for (let k = 0; k < 3; k++) await journey(i++, "accepted", -1);
  for (let k = 0; k < 6; k++) await journey(i++, "sent", -k - 1);
  for (let k = 0; k < 8; k++) await journey(i++, "lead", -k);
  // A few lost leads for conversion reporting.
  const lostLeads = await db.select().from(t.leads).where(and(eq(t.leads.orgId, orgId), eq(t.leads.stageKey, "nurture"))).limit(2);
  for (const l of lostLeads) await db.update(t.leads).set({ stageKey: "lost", status: "lost", lostReason: "Price" }).where(eq(t.leads.id, l.id));

  // Residential proposal (Workflow B) with measured windows.
  const res = await mkCustomer(80, { type: "residential", firstName: "Hannah", lastName: "Whitfield", email: "hannah.whitfield@example.com", phone: "5125550881" });
  const [house] = await db.insert(t.properties).values({ orgId, customerId: res.id, name: "Whitfield residence", kind: "residential", addressLine1: "41 Sample Ridge Dr", city: "Austin", state: "TX", postalCode: "78732", floors: 2, isSample: true }).returning();
  await db.insert(t.propertyWindows).values([
    { orgId, propertyId: house.id, floor: "1", room: "Living room", label: "West picture window", widthIn: 96, heightIn: 60, quantity: 2, glassType: "dual_pane", orientation: "W" },
    { orgId, propertyId: house.id, floor: "1", room: "Kitchen", widthIn: 36, heightIn: 48, quantity: 3, glassType: "single_clear", orientation: "S" },
    { orgId, propertyId: house.id, floor: "2", room: "Primary bedroom", widthIn: 48, heightIn: 60, quantity: 2, glassType: "single_clear", orientation: "W", accessRequirement: "ladder" },
  ]);
  const { lead: resLead } = await captureLead(db, orgId, { customerId: res.id, title: "Whitfield residence — west-facing heat", serviceCategory: "residential", source: "website", locationId: ctx.loc.main.id });
  await db.update(t.leads).set({ stageKey: "site_inspection", isSample: true, assignedTo: salesReps[1] }).where(eq(t.leads.id, resLead.id));
  const archFilms = films.filter((f) => f.application === "architectural").map((f) => f.id);
  const { estimate: resEst } = await createArchitecturalEstimate(db, { orgId, userId: salesReps[1] }, { customerId: res.id, propertyId: house.id, locationId: ctx.loc.main.id, leadId: resLead.id, filmIds: [archFilms[0], archFilms[2]], recommendedFilmId: archFilms[0], travelMiles: 18 });
  await db.update(t.estimates).set({ isSample: true }).where(eq(t.estimates.id, resEst.id));

  // Commercial account (Workflow C).
  const com = await mkCustomer(81, { type: "commercial", firstName: "Robert", lastName: "Kline", companyName: "Kline Dental Group (sample)", email: "office@klinedental.example", phone: "5125550882" });
  const [office] = await db.insert(t.properties).values({ orgId, customerId: com.id, name: "Kline Dental — Main office", kind: "commercial", addressLine1: "900 Example Ave Suite 200", city: "Austin", state: "TX", postalCode: "78704", buildings: 1, floors: 2, isSample: true, accessNotes: "After 6pm installs only." }).returning();
  await db.insert(t.propertyWindows).values([
    { orgId, propertyId: office.id, floor: "1", room: "Reception", label: "Storefront", widthIn: 120, heightIn: 96, quantity: 2, glassType: "single_tempered", orientation: "E", accessRequirement: "ladder" },
    { orgId, propertyId: office.id, floor: "1", room: "Operatory 1", widthIn: 60, heightIn: 48, quantity: 2, glassType: "single_clear", orientation: "S" },
    { orgId, propertyId: office.id, floor: "2", room: "Conference", widthIn: 72, heightIn: 60, quantity: 3, glassType: "low_e", orientation: "S", accessRequirement: "lift" },
  ]);
  const { lead: comLead } = await captureLead(db, orgId, { customerId: com.id, title: "Kline Dental — privacy + heat", serviceCategory: "commercial", source: "referral", locationId: ctx.loc.main.id });
  await db.update(t.leads).set({ stageKey: "estimate_needed", isSample: true, assignedTo: salesReps[1], valueCents: 450000 }).where(eq(t.leads.id, comLead.id));

  // Dealership account (Workflow D).
  const [dealer] = await db.insert(t.fleetAccounts).values({ orgId, locationId: ctx.loc.main.id, name: "Lone Star Auto Group (sample)", type: "dealership", billingEmail: "accounts@lonestar.example", phone: "(512) 555-0300", paymentTermsDays: 30, creditLimitCents: 1500000, discountBps: 1500, poRequired: true, isSample: true }).returning();
  const [fleet] = await db.insert(t.fleetAccounts).values({ orgId, locationId: ctx.loc.north.id, name: "Hill Country Plumbing Fleet (sample)", type: "fleet", billingEmail: "fleet@hcplumbing.example", paymentTermsDays: 15, creditLimitCents: 500000, discountBps: 1000, isSample: true }).returning();
  await db.insert(t.fleetPriceOverrides).values({ orgId, fleetAccountId: dealer.id, vehicleClassId: classes.sedan, coverageKey: "front_two", priceCents: 7500 });
  const dealerContact = await mkCustomer(82, { type: "dealership", firstName: "Maria", lastName: "Gonzales", companyName: "Lone Star Auto Group (sample)", email: "partner@lonestar.example", phone: "5125550883", fleetAccountId: dealer.id });
  await mkCustomer(83, { type: "fleet", firstName: "Dale", lastName: "Hutchins", companyName: "Hill Country Plumbing (sample)", email: "fleet@hcplumbing.example", phone: "5125550884", fleetAccountId: fleet.id });
  for (const [k, car] of [CARS[0], CARS[3], CARS[0], CARS[13]].entries()) {
    await db.insert(t.vehicles).values({ orgId, fleetAccountId: dealer.id, customerId: dealerContact.id, year: car.year, make: car.make, model: car.model, color: car.color, vehicleClassId: classes[car.cls], vin: `SAMPLEVIN0000${k}`.padEnd(17, "0"), unitNumber: `STK-${2201 + k}`, isSample: true });
  }
  await db.insert(t.users).values({ orgId, kind: "partner", email: "partner@lonestar.example", name: "Maria Gonzales", roleKey: "partner", passwordHash: await bcrypt.hash(DEMO_PASSWORD, 10), fleetAccountId: dealer.id, customerId: dealerContact.id, isSample: true });

  // Portal demo customer = first customer created.
  const [firstCustomer] = await db.select().from(t.customers).where(and(eq(t.customers.orgId, orgId), eq(t.customers.email, "ashley.turner0@example.com"))).limit(1);
  if (firstCustomer) {
    await db.insert(t.users).values({ orgId, kind: "customer", email: firstCustomer.email!, name: `${firstCustomer.firstName} ${firstCustomer.lastName}`, roleKey: "customer", customerId: firstCustomer.id, isSample: true });
    const [w] = await db.select().from(t.warranties).where(eq(t.warranties.customerId, firstCustomer.id)).limit(1);
    if (w) {
      const { submitClaim } = await import("@/lib/services/warranty");
      const claim = await submitClaim(db, { orgId, warrantyId: w.id, customerId: firstCustomer.id, issueType: "Bubbling", description: "Small bubble near the top edge of the driver window (sample claim)." });
      await db.update(t.warrantyClaims).set({ status: "under_review" }).where(eq(t.warrantyClaims.id, claim.id));
      await db.insert(t.warrantyClaimEvents).values({ claimId: claim.id, status: "under_review", note: "Reviewing photos — sample", userId: ctx.users["manager@tintit.example"] });
    }
    await db.insert(t.feedback).values({ orgId, customerId: firstCustomer.id, rating: 5, comment: "Sample feedback entry for the reputation module.", status: "new" });
  }

  // Inbox: a few conversations.
  const { recordInbound } = await import("@/lib/services/messaging");
  const someCustomers = await db.select().from(t.customers).where(and(eq(t.customers.orgId, orgId), eq(t.customers.isSample, true))).limit(4);
  const inbound = ["Hi! Do you have anything open Saturday for a Model Y?", "Is ceramic worth it over carbon for my truck?", "Can I drop my car off the night before?", "What shade do most people choose for the front windows?"];
  for (const [k, c] of someCustomers.entries()) await recordInbound(db, { orgId, customerId: c.id, channel: k % 2 ? "web" : "sms", from: c.phone ?? c.email ?? "unknown", body: inbound[k] });

  // Expenses for profitability.
  const cats = Object.fromEntries((await db.select().from(t.expenseCategories).where(eq(t.expenseCategories.orgId, orgId))).map((c) => [c.name, c.id]));
  for (let m = 0; m < 3; m++) {
    const dk = addDaysToKey(today, -m * 30 - 2);
    await db.insert(t.expenses).values([
      { orgId, locationId: ctx.loc.main.id, categoryId: cats.Rent, vendor: "Sample Landlord LLC", description: "Main Studio rent", amountCents: 420000, incurredOn: dk, recurrence: "monthly", isSample: true },
      { orgId, locationId: ctx.loc.north.id, categoryId: cats.Rent, vendor: "Sample Properties", description: "North Studio rent", amountCents: 260000, incurredOn: dk, recurrence: "monthly", isSample: true },
      { orgId, locationId: ctx.loc.main.id, categoryId: cats.Utilities, vendor: "City Utilities", description: "Electric & water", amountCents: 48000 + m * 3500, incurredOn: dk, recurrence: "monthly", isSample: true },
      { orgId, categoryId: cats.Marketing, vendor: "Google Ads", description: "Search campaign", amountCents: 90000, incurredOn: dk, isSample: true },
      { orgId, categoryId: cats.Software, vendor: "Software subscriptions", description: "Monthly tools", amountCents: 12900, incurredOn: dk, recurrence: "monthly", isSample: true },
      { orgId, categoryId: cats.Insurance, vendor: "Sample Insurance Co.", description: "General liability", amountCents: 31000, incurredOn: dk, recurrence: "monthly", isSample: true },
    ]);
  }

  // Tasks.
  await db.insert(t.tasks).values([
    { orgId, title: "Approve PO-1001 (IR ceramic restock)", priority: "high", status: "todo", department: "inventory", assignedTo: ctx.ownerId, dueAt: new Date(Date.now() + 86400_000), relatedType: "purchase_order", isSample: true },
    { orgId, title: "Schedule site inspection — Whitfield residence", priority: "normal", status: "todo", department: "sales", assignedTo: salesReps[1], dueAt: new Date(Date.now() + 2 * 86400_000), relatedType: "lead", relatedId: resLead.id, isSample: true },
    { orgId, title: "Measure Kline Dental conference room", priority: "normal", status: "in_progress", department: "sales", assignedTo: salesReps[1], dueAt: new Date(Date.now() + 3 * 86400_000), relatedType: "lead", relatedId: comLead.id, isSample: true },
    { orgId, title: "Replace demo photos with real gallery images", priority: "normal", status: "todo", department: "marketing", assignedTo: ctx.users["marketing@tintit.example"], dueAt: new Date(Date.now() + 5 * 86400_000), isSample: true },
    { orgId, title: "Verify Texas tint guidance before publishing", priority: "urgent", status: "todo", department: "office", assignedTo: ctx.ownerId, dueAt: new Date(Date.now() + 2 * 86400_000), isSample: true },
  ]);

  // Marketing campaign draft.
  await db.insert(t.campaigns).values({ orgId, name: "Summer heat campaign (draft)", channel: "email", kind: "seasonal", status: "draft", subject: "Beat the heat", body: "Hi {{firstName}},\n\nSummer is coming. Book ceramic tint now and use code WELCOME10.\n\n{{quoteUrl}}", segment: { type: "all_marketing_email" }, utmCampaign: "summer-heat", createdBy: ctx.users["marketing@tintit.example"] });

  // Mark all sample events/automation side-effects from history as processed.
  await db.update(t.backgroundJobs).set({ status: "cancelled" }).where(eq(t.backgroundJobs.status, "queued"));
  void randomCode;
  void normalizePhone;
}

export async function seedAutomations(db: DbOrTx, ctx: { orgId: string }) {
  const { orgId } = ctx;
  const A = (v: Omit<typeof t.automations.$inferInsert, "orgId">) => db.insert(t.automations).values({ orgId, isActive: true, isLive: false, ...v });
  await A({
    key: "new_lead",
    name: "New website lead",
    description: "Assign a rep, notify the team, acknowledge the customer and create a call task.",
    triggerEvent: "lead.created",
    steps: [
      { type: "assign_salesperson", delayMinutes: 0, params: { roles: ["sales"] } },
      { type: "notify_staff", delayMinutes: 0, params: { title: "New lead: {{customerName}}", roles: ["manager", "sales"], link: "/admin/leads/{{leadId}}" } },
      { type: "send_message", delayMinutes: 0, params: { template: "lead_ack", channel: "sms" } },
      { type: "create_task", delayMinutes: 0, params: { title: "Call {{customerName}} about their tint request", dueInMinutes: 60, priority: "high" } },
    ],
    cancelOn: [],
  });
  await A({
    key: "estimate_follow_up",
    name: "Estimate follow-up",
    description: "Follow up 2 days after sending; create a task at day 4. Stops when accepted or declined.",
    triggerEvent: "estimate.sent",
    steps: [
      { type: "send_message", delayMinutes: 2 * 24 * 60, params: { template: "estimate_followup", channel: "sms" } },
      { type: "create_task", delayMinutes: 2 * 24 * 60, params: { title: "Call about estimate {{estimateNumber}}", dueInMinutes: 240 } },
    ],
    cancelOn: ["estimate.accepted", "estimate.declined", "appointment.booked"],
  });
  await A({
    key: "deposit_paid",
    name: "Deposit paid",
    description: "After a verified deposit: send a receipt and notify the location.",
    triggerEvent: "deposit.paid",
    steps: [
      { type: "send_message", delayMinutes: 0, params: { template: "receipt", channel: "email" } },
      { type: "notify_staff", delayMinutes: 0, params: { title: "Deposit received — {{customerName}}", roles: ["manager"], level: "success" } },
    ],
  });
  await A({
    key: "booking_confirmed",
    name: "Booking confirmation",
    description: "Confirm the appointment by text and email.",
    triggerEvent: "appointment.confirmed",
    steps: [
      { type: "send_message", delayMinutes: 0, params: { template: "booking_confirmed", channel: "sms" } },
      { type: "send_message", delayMinutes: 0, params: { template: "booking_confirmed", channel: "email" } },
    ],
  });
  await A({ key: "appointment_reminder", name: "Appointment reminders", description: "Sent at the hours configured in Settings → Notifications.", triggerEvent: "appointment.upcoming", steps: [{ type: "send_message", delayMinutes: 0, params: { template: "appointment_reminder", channel: "sms" } }] });
  await A({
    key: "checked_in",
    name: "Customer checked in",
    description: "Text the customer and notify installers.",
    triggerEvent: "customer.checked_in",
    steps: [
      { type: "send_message", delayMinutes: 0, params: { template: "checked_in", channel: "sms" } },
      { type: "notify_staff", delayMinutes: 0, params: { title: "Vehicle checked in — {{jobNumber}}", roles: ["installer"], link: "/installer" } },
    ],
  });
  await A({ key: "job_complete", name: "Installation complete", description: "Pickup notice with balance and pay link.", triggerEvent: "job.completed", steps: [{ type: "send_message", delayMinutes: 0, params: { template: "job_complete", channel: "sms" } }] });
  await A({ key: "final_payment", name: "Final payment received", description: "Receipt with aftercare instructions.", triggerEvent: "invoice.paid", steps: [{ type: "send_message", delayMinutes: 0, params: { template: "receipt", channel: "email" } }] });
  await A({ key: "warranty_delivered", name: "Warranty certificate delivery", description: "Email the digital warranty link.", triggerEvent: "warranty.issued", steps: [{ type: "send_message", delayMinutes: 30, params: { template: "warranty_delivered", channel: "email" } }] });
  await A({ key: "review_request", name: "Review invitation", description: "Invite every delivered customer to leave a review (no gating).", triggerEvent: "job.delivered", steps: [{ type: "request_review", delayMinutes: 24 * 60, params: {} }] });
  await A({
    key: "low_stock",
    name: "Low inventory",
    description: "Notify inventory and create a reorder task.",
    triggerEvent: "inventory.low_stock",
    steps: [
      { type: "notify_staff", delayMinutes: 0, params: { title: "Low stock: {{itemName}}", roles: ["inventory_manager", "owner"], level: "warning", link: "/admin/inventory" } },
      { type: "create_task", delayMinutes: 0, params: { title: "Reorder {{itemName}}", dueInMinutes: 24 * 60, department: "inventory" } },
    ],
  });
  await A({
    key: "overdue_invoice",
    name: "Overdue invoice",
    description: "Notify accounting and send a payment reminder.",
    triggerEvent: "invoice.overdue",
    steps: [
      { type: "notify_staff", delayMinutes: 0, params: { title: "Invoice {{invoiceNumber}} overdue", roles: ["accountant", "owner"], level: "warning" } },
      { type: "send_message", delayMinutes: 0, params: { template: "invoice_overdue", channel: "email" } },
    ],
  });
}
