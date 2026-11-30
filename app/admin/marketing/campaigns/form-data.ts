import "server-only";
import { asc, desc, eq, sql } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import { customers, discounts } from "@/lib/db/schema";
import { getLocations } from "@/lib/services/core";

/** Options shared by the campaign builder pages. */
export async function campaignFormData(db: DbOrTx, orgId: string) {
  const locations = (await getLocations(db, orgId)).map((l) => ({ id: l.id, name: l.name }));
  const tagRows = await db.execute<{ tag: string }>(sql`select distinct jsonb_array_elements_text(${customers.tags}) as tag from ${customers} where ${customers.orgId} = ${orgId} order by 1 limit 200`);
  const tags = (Array.isArray(tagRows) ? tagRows : ((tagRows as { rows?: { tag: string }[] }).rows ?? [])).map((r) => r.tag);
  const discountOptions = (await db.select().from(discounts).where(eq(discounts.orgId, orgId)).orderBy(desc(discounts.isActive), asc(discounts.code))).map((d) => ({ id: d.id, code: d.code, active: d.isActive }));
  return { locations, tags, discountOptions };
}
