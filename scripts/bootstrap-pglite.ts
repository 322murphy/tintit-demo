import { getDb } from "../lib/db";
import { profiles } from "../lib/db/schema";
import { eq } from "drizzle-orm";

async function main() {
  process.env.USE_PGLITE = "1";
  const db = await getDb();
  const rows = await db.select().from(profiles).where(eq(profiles.email, "owner@tintit.local"));
  console.log(rows.map((r) => ({ email: r.email, role: r.role })));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
