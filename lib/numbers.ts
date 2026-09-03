import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { counters } from "@/lib/db/schema";

export async function nextNumber(key: string, prefix: string) {
  const db = await getDb();
  const rows = await db
    .insert(counters)
    .values({ key, value: 1001 })
    .onConflictDoUpdate({
      target: counters.key,
      set: { value: sql`${counters.value} + 1` },
    })
    .returning();
  const value = rows[0]?.value ?? 1001;
  return `${prefix}-${value}`;
}
