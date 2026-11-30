import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { discounts } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { DiscountsCard } from "@/components/settings/discount-table";

export const metadata: Metadata = { title: "Discount codes" };

export default async function MarketingDiscountsPage() {
  const ctx = await requireStaff("marketing.view");
  const db = await getDb();
  const rows = await db.select().from(discounts).where(eq(discounts.orgId, ctx.orgId)).orderBy(desc(discounts.isActive), desc(discounts.createdAt));
  return <DiscountsCard rows={rows} canEdit={can(ctx, "marketing.update") || can(ctx, "settings.update")} />;
}
