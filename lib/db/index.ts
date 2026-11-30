import path from "node:path";
import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { drizzle as drizzlePglite, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

/**
 * Both drivers expose the same Drizzle query builder. The app is typed against
 * the PGlite flavour; the postgres-js instance is structurally compatible.
 */
export type Db = PgliteDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type DbOrTx = Db | Tx;

type DbState = { db: Db; driver: "pglite" | "postgres"; ready: Promise<void>; close: () => Promise<void> };

const globalForDb = globalThis as unknown as { __tintitDb?: DbState };

export function migrationsFolder() {
  return path.join(process.cwd(), "drizzle");
}

function createState(): DbState {
  const url = process.env.DATABASE_URL;
  if (url) {
    const client = postgres(url, { max: Number(process.env.DATABASE_POOL_MAX ?? 10), prepare: false });
    const db = drizzlePostgres(client, { schema }) as unknown as Db;
    return { db, driver: "postgres", ready: Promise.resolve(), close: () => client.end() };
  }

  const dataDir = process.env.PGLITE_DATA_DIR === "memory://" ? "memory://" : path.resolve(process.cwd(), process.env.PGLITE_DATA_DIR ?? "./data/pglite");
  if (dataDir !== "memory://") fs.mkdirSync(dataDir, { recursive: true });
  const client = new PGlite(dataDir, { extensions: { btree_gist } });
  const db = drizzlePglite(client, { schema });
  const ready = (async () => {
    await client.waitReady;
    await migratePglite(db, { migrationsFolder: migrationsFolder() });
    if (process.env.DEMO_MODE !== "false" && process.env.SKIP_AUTO_SEED !== "1") {
      const { ensureDemoSeed } = await import("./seed");
      await ensureDemoSeed(db);
    }
  })();
  return { db, driver: "pglite", ready, close: () => client.close() };
}

function state(): DbState {
  if (!globalForDb.__tintitDb) globalForDb.__tintitDb = createState();
  return globalForDb.__tintitDb;
}

/** Resolves once migrations (and, in demo mode, the seed) have completed. */
export async function getDb(): Promise<Db> {
  const s = state();
  await s.ready;
  return s.db;
}

export function dbDriver() {
  return state().driver;
}

export async function closeDb() {
  const s = globalForDb.__tintitDb;
  if (!s) return;
  globalForDb.__tintitDb = undefined;
  await s.close();
}

export { schema };
