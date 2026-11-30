import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { filmProducts, inventoryItems, suppliers } from "@/lib/db/schema";
import { requireStaff } from "@/lib/auth/session";
import { activeLocationId } from "@/lib/auth/location";
import { getLocations } from "@/lib/services/core";
import { Card, CardBody, EmptyState, PageHeader, strParam } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { PoForm } from "./po-form";

export const metadata: Metadata = { title: "New purchase order" };

export default async function NewPoPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("purchasing.create");
  const params = await searchParams;
  const db = await getDb();
  const [sups, locs, items] = await Promise.all([
    db.select().from(suppliers).where(and(eq(suppliers.orgId, ctx.orgId), eq(suppliers.isActive, true))).orderBy(asc(suppliers.name)),
    getLocations(db, ctx.orgId, { activeOnly: true, ids: ctx.locationIds }),
    db
      .select({ i: inventoryItems, widths: filmProducts.rollWidthsIn, length: filmProducts.rollLengthFt })
      .from(inventoryItems)
      .leftJoin(filmProducts, eq(filmProducts.id, inventoryItems.filmProductId))
      .where(and(eq(inventoryItems.orgId, ctx.orgId), eq(inventoryItems.isActive, true)))
      .orderBy(asc(inventoryItems.name)),
  ]);
  if (!sups.length) {
    return (
      <>
        <PageHeader title="New purchase order" breadcrumbs={[{ label: "Purchase orders", href: "/admin/purchase-orders" }, { label: "New" }]} />
        <EmptyState title="Add a supplier first" description="Purchase orders are placed with a supplier." action={<LinkButton href="/admin/suppliers/new">New supplier</LinkButton>} />
      </>
    );
  }
  const active = await activeLocationId(ctx);
  const itemParam = strParam(params.itemId);
  const preItem = items.find((x) => x.i.id === itemParam);
  return (
    <>
      <PageHeader title="New purchase order" breadcrumbs={[{ label: "Purchase orders", href: "/admin/purchase-orders" }, { label: "New" }]} description="Draft orders can be submitted for approval now or later." />
      <Card className="max-w-5xl">
        <CardBody>
          <PoForm
            suppliers={sups.map((s) => ({ value: s.id, label: s.name, leadTimeDays: s.leadTimeDays, minOrderCents: s.minOrderCents }))}
            locations={locs.map((l) => ({ value: l.id, label: l.name }))}
            items={items.map(({ i, widths, length }) => {
              const sizeMatch = i.name.match(/(\d{2,3})"/);
              return { id: i.id, name: i.name, sku: i.sku, unit: i.unit, kind: i.kind, supplierId: i.supplierId, unitCostCents: i.unitCostCents, reorderQty: i.reorderQty, rollWidthIn: sizeMatch ? Number(sizeMatch[1]) : (widths?.[0] ?? null), rollLengthFt: i.kind === "film" ? (length ?? 100) : null };
            })}
            initial={{ supplierId: strParam(params.supplierId) ?? preItem?.i.supplierId ?? sups[0].id, locationId: locs.find((l) => l.id === strParam(params.locationId))?.id ?? locs.find((l) => l.id === active)?.id ?? locs[0]?.id ?? "", itemId: preItem?.i.id ?? null }}
          />
        </CardBody>
      </Card>
    </>
  );
}
