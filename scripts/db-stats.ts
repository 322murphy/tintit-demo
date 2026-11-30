import { config } from "./env";

config();

/** Prints row counts and key distributions — handy after seeding or migrations. */
async function main() {
  process.env.SKIP_AUTO_SEED = "1";
  const { getDb, closeDb } = await import("../lib/db");
  const { sql } = await import("drizzle-orm");
  const db = await getDb();
  const rows = async (q: ReturnType<typeof sql>) => ((await db.execute(q)) as unknown as { rows: Record<string, unknown>[] }).rows;
  const tables = ["customers", "vehicles", "leads", "estimates", "jobs", "appointments", "invoices", "payments", "warranties", "warranty_claims", "inventory_transactions", "film_rolls", "domain_events", "automations", "cms_pages", "messages", "tasks", "expenses", "fleet_accounts", "users"];
  const counts: string[] = [];
  for (const tbl of tables) counts.push(`${tbl}=${(await rows(sql.raw(`select count(*)::int as n from ${tbl}`)))[0].n}`);
  console.log(counts.join("  "));
  console.log("jobs:", (await rows(sql`select status, count(*)::int n from jobs group by 1 order by 1`)).map((r) => `${r.status}:${r.n}`).join(", "));
  console.log("invoices:", (await rows(sql`select kind, status, count(*)::int n, sum(total_cents)::int total from invoices group by 1,2 order by 1,2`)).map((r) => `${r.kind}/${r.status}:${r.n} ($${Number(r.total) / 100})`).join(", "));
  console.log("payments:", JSON.stringify(await rows(sql`select count(*)::int n, sum(amount_cents)::int total, min(received_at) first, max(received_at) last from payments`)));
  console.log("leads:", (await rows(sql`select stage_key, count(*)::int n from leads group by 1 order by 1`)).map((r) => `${r.stage_key}:${r.n}`).join(", "));
  console.log("appointments:", (await rows(sql`select status, count(*)::int n from appointments group by 1 order by 1`)).map((r) => `${r.status}:${r.n}`).join(", "));
  console.log("exclusion constraints:", (await rows(sql`select conname from pg_constraint where conname like 'appointments_no%'`)).map((r) => r.conname).join(", "));
  console.log("rolls:", (await rows(sql`select code, remaining_ft, status from film_rolls order by code`)).map((r) => `${r.code}:${Number(r.remaining_ft).toFixed(1)}ft:${r.status}`).join(" "));
  await closeDb();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
