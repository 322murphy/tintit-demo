import fs from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import * as schema from "./schema";
import { profiles } from "./schema";

type AppDb =
  | ReturnType<typeof drizzlePostgres<typeof schema>>
  | ReturnType<typeof drizzlePglite<typeof schema>>;

let db: AppDb | null = null;
let init: Promise<AppDb> | null = null;

export function isDbConfigured() {
  return true;
}

function postgresReachable() {
  return process.env.SKIP_DB !== "1" && Boolean(process.env.DATABASE_URL) && process.env.USE_PGLITE !== "1";
}

async function applySql(execSql: (sql: string) => Promise<unknown>) {
  const file = path.join(process.cwd(), "drizzle", "0000_nasty_wendigo.sql");
  const raw = fs.readFileSync(file, "utf8");
  for (const part of raw.split("--> statement-breakpoint")) {
    const stmt = part.trim();
    if (stmt) await execSql(stmt);
  }
}

async function createPgliteDb() {
  const dataDir = path.join(process.cwd(), "data", "pglite");
  fs.mkdirSync(dataDir, { recursive: true });
  const client = new PGlite(dataDir);
  await client.waitReady;
  const instance = drizzlePglite(client, { schema });
  const rel = (await client.query("select to_regclass('public.profiles') as rel")) as {
    rows?: { rel: string | null }[];
  };
  if (!rel.rows?.[0]?.rel) {
    await applySql((sql) => client.exec(sql));
  }
  const existing = await instance.select().from(profiles).where(eq(profiles.email, "owner@tintit.local")).limit(1);
  if (!existing.length) {
    const { seedDatabase } = await import("../../scripts/seed");
    await seedDatabase(instance);
  }
  return instance;
}

async function createPostgresDb() {
  const url = process.env.DATABASE_URL!;
  const client = postgres(url, { max: 4, connect_timeout: 2, idle_timeout: 10 });
  return drizzlePostgres(client, { schema });
}

async function initDb() {
  if (postgresReachable()) {
    try {
      const instance = await createPostgresDb();
      await instance.select().from(profiles).limit(1);
      const owner = await instance.select().from(profiles).where(eq(profiles.email, "owner@tintit.local")).limit(1);
      if (!owner.length) {
        const { seedDatabase } = await import("../../scripts/seed");
        await seedDatabase(instance);
      }
      return instance;
    } catch {
      // fall through to embedded DB
    }
  }
  return createPgliteDb();
}

export async function getDb() {
  if (db) return db;
  if (!init) init = initDb();
  db = await init;
  return db;
}

export type Database = Awaited<ReturnType<typeof getDb>>;
