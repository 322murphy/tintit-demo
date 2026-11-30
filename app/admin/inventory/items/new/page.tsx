import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { filmProducts, suppliers } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { ItemForm } from "../../panels";

export const metadata: Metadata = { title: "New inventory item" };

export default async function NewItemPage() {
  const ctx = await requireStaff("inventory.create");
  const db = await getDb();
  const [films, sups] = await Promise.all([
    db.select({ id: filmProducts.id, name: filmProducts.name }).from(filmProducts).where(eq(filmProducts.orgId, ctx.orgId)).orderBy(asc(filmProducts.position)),
    db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).where(eq(suppliers.orgId, ctx.orgId)).orderBy(asc(suppliers.name)),
  ]);
  return (
    <>
      <PageHeader title="New inventory item" breadcrumbs={[{ label: "Inventory", href: "/admin/inventory" }, { label: "New item" }]} />
      <Card className="max-w-3xl">
        <CardBody>
          <ItemForm films={films.map((f) => ({ value: f.id, label: f.name }))} suppliers={sups.map((s) => ({ value: s.id, label: s.name }))} showCost={can(ctx, "financials.view")} />
        </CardBody>
      </Card>
    </>
  );
}
