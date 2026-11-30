import fs from "node:fs";
import path from "node:path";
import { config } from "./env";

config();

/** Deletes the embedded development database and re-seeds it. Never touches DATABASE_URL. */
async function main() {
  if (process.env.DATABASE_URL) throw new Error("db:reset only works with the embedded PGlite database. Unset DATABASE_URL.");
  const dir = path.resolve(process.cwd(), process.env.PGLITE_DATA_DIR ?? "./data/pglite");
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`Removed ${dir}`);
  process.env.SKIP_AUTO_SEED = "1";
  const { getDb, closeDb } = await import("../lib/db");
  const { ensureDemoSeed } = await import("../lib/db/seed");
  const started = Date.now();
  await ensureDemoSeed(await getDb());
  console.log(`Fresh demo database ready in ${((Date.now() - started) / 1000).toFixed(1)}s.`);
  await closeDb();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
