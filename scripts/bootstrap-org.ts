import { config } from "./env";

config();

/**
 * Creates a REAL (non-demo) organization: owner account, roles, first location,
 * default pipeline, templates, inspection checklists, automations (test mode),
 * service categories and vehicle classes — no customers, prices or sample data.
 * The owner then completes Admin → Onboarding.
 *
 *   DATABASE_URL=… npx tsx scripts/bootstrap-org.ts --name "Acme Tint" --owner owner@acme.com --owner-name "Pat Owner" --tz America/Chicago
 */
function arg(name: string, fallback?: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
}

async function main() {
  const name = arg("name");
  const ownerEmail = arg("owner")?.toLowerCase();
  const ownerName = arg("owner-name", "Owner")!;
  const tz = arg("tz", "America/Chicago")!;
  if (!name || !ownerEmail) throw new Error('Usage: --name "Business" --owner email [--owner-name "Name"] [--tz Zone]');
  process.env.SKIP_AUTO_SEED = "1";
  const bcrypt = (await import("bcryptjs")).default;
  const { randomBytes } = await import("node:crypto");
  const { getDb, closeDb } = await import("../lib/db");
  const t = await import("../lib/db/schema");
  const { DEFAULT_ROLES } = await import("../lib/auth/permissions");
  const { writeSetting } = await import("../lib/settings");
  const { seedBaseConfig, seedAutomations } = await import("../lib/db/seed");
  const { POLICIES } = await import("../lib/db/seed-content");
  const { slugify } = await import("../lib/utils");
  const db = await getDb();

  const tempPassword = randomBytes(12).toString("base64url");
  await db.transaction(async (tx) => {
    const [org] = await tx.insert(t.organizations).values({ name, slug: slugify(name), isDemo: false }).returning();
    for (const r of DEFAULT_ROLES) await tx.insert(t.roles).values({ orgId: org.id, key: r.key, name: r.name, description: r.description, permissions: r.permissions, isSystem: true, allLocations: r.allLocations });
    const [loc] = await tx.insert(t.locations).values({ orgId: org.id, name: "Main location", slug: "main", timezone: tz, hours: {} }).returning();
    const [owner] = await tx.insert(t.users).values({ orgId: org.id, email: ownerEmail, name: ownerName, roleKey: "owner", passwordHash: await bcrypt.hash(tempPassword, 12) }).returning();
    await tx.insert(t.locationMemberships).values({ userId: owner.id, locationId: loc.id });
    await tx.insert(t.employeeProfiles).values({ userId: owner.id, orgId: org.id, title: "Owner" });
    await writeSetting(tx, org.id, "company", { name });
    await writeSetting(tx, org.id, "regional", { timezone: tz });
    await writeSetting(tx, org.id, "policies", { ...POLICIES });
    await seedBaseConfig(tx, org.id);
    await seedAutomations(tx, { orgId: org.id });
    const cats: Record<string, string> = {};
    for (const [i, [key, label]] of [["automotive", "Automotive"], ["residential", "Residential"], ["commercial", "Commercial"], ["addon", "Add-ons & optional services"]].entries()) {
      cats[key] = (await tx.insert(t.serviceCategories).values({ orgId: org.id, key, name: label, position: i }).returning())[0].id;
    }
    const svc = [
      ["automotive", "Automotive window tint", "automotive-window-tint", "automotive"],
      ["automotive", "Tint removal", "tint-removal", "automotive"],
      ["residential", "Residential window film", "residential-window-tint", "architectural"],
      ["commercial", "Commercial window film", "commercial-window-tint", "architectural"],
    ] as const;
    for (const [i, [cat, label, slug, mode]] of svc.entries()) await tx.insert(t.services).values({ orgId: org.id, categoryId: cats[cat], name: label, slug, pricingMode: mode, position: i });
    for (const [i, [key, label, review]] of [["coupe", "Coupe / 2-door", false], ["sedan", "Sedan", false], ["hatchback", "Hatchback / wagon", false], ["suv", "SUV / crossover", false], ["truck", "Pickup truck", false], ["van", "Van / minivan", false], ["exotic", "Exotic / specialty", true]].entries()) {
      await tx.insert(t.vehicleClasses).values({ orgId: org.id, key: key as string, name: label as string, requiresManualReview: review as boolean, position: i });
    }
  });
  console.log(`Organization "${name}" created.\nOwner: ${ownerEmail}\nTemporary password (shown once): ${tempPassword}\nSign in, change the password, then complete Admin → Onboarding (prices, films, hours, policies).`);
  await closeDb();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
