import { config } from "./env";

config();

async function main() {
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEMO_SEED !== "true") {
    throw new Error("Refusing to seed demo data in production. Set ALLOW_DEMO_SEED=true to override.");
  }
  process.env.SKIP_AUTO_SEED = "1";
  const { getDb, closeDb } = await import("../lib/db");
  const { ensureDemoSeed } = await import("../lib/db/seed");
  const db = await getDb();
  const started = Date.now();
  const created = await ensureDemoSeed(db);
  console.log(created ? `Demo data created in ${((Date.now() - started) / 1000).toFixed(1)}s.` : "Database already has an organization; nothing to do.");
  await closeDb();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
