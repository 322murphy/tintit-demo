import { config } from "./env";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";

config();

/** Applies migrations to DATABASE_URL (staging/production). PGlite migrates itself on startup. */
async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    const { getDb, closeDb } = await import("../lib/db");
    process.env.SKIP_AUTO_SEED = "1";
    await getDb();
    await closeDb();
    console.log("Embedded PGlite database migrated.");
    return;
  }
  const client = postgres(url, { max: 1 });
  await migrate(drizzle(client), { migrationsFolder: "drizzle" });
  await client.end();
  console.log("Migrations applied.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
