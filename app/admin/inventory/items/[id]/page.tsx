import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { filmProducts, filmRolls, inventoryItems, jobs, locations, materialReservations, suppliers, users } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { getLocations, orgTimezone } from "@/lib/services/core";
import { itemLedger, stockSummary } from "@/lib/services/inventory";
import { Badge, Card, CardBody, CardHeader, DataTable, DefinitionList, PageHeader, Stat, StatusBadge, Tabs } from "@/components/ui/primitives";
import { TXN_TYPE_LABELS, formatQty } from "@/components/ops/styles";
import { formatCents } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { titleCase } from "@/lib/utils";
import { AdjustDialog, ItemForm, ReceiveDialog, TransferDialog } from "../../panels";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const db = await getDb();
  const [i] = await db.select({ name: inventoryItems.name }).from(inventoryItems).where(eq(inventoryItems.id, id)).limit(1);
  return { title: i?.name ?? "Inventory item" };
}

export default async function ItemPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireStaff("inventory.view");
  const { id } = await params;
  const { tab = "ledger" } = await searchParams;
  const db = await getDb();
  const [item] = await db.select().from(inventoryItems).where(and(eq(inventoryItems.id, id), eq(inventoryItems.orgId, ctx.orgId))).limit(1);
  if (!item) notFound();
  const scoped = await scopedLocationIds(ctx);
  const locs = await getLocations(db, ctx.orgId, { activeOnly: true, ids: ctx.locationIds });
  const visibleLocs = scoped ? locs.filter((l) => scoped.includes(l.id)) : locs;
  const locIds = visibleLocs.map((l) => l.id);
  const tz = await orgTimezone(db, ctx.orgId);
  const canFin = can(ctx, "financials.view");
  const canUpdate = can(ctx, "inventory.update");

  const [summary, ledgerRaw, rolls, [film], [supplier], reserved, allFilms, allSuppliers] = await Promise.all([
    stockSummary(db, ctx.orgId, locIds),
    itemLedger(db, ctx.orgId, item.id, 200),
    db.select({ r: filmRolls, loc: locations.name }).from(filmRolls).innerJoin(locations, eq(locations.id, filmRolls.locationId)).where(and(eq(filmRolls.itemId, item.id), inArray(filmRolls.locationId, locIds.length ? locIds : ["00000000-0000-0000-0000-000000000000"]))).orderBy(asc(filmRolls.code)),
    item.filmProductId ? db.select().from(filmProducts).where(eq(filmProducts.id, item.filmProductId)).limit(1) : Promise.resolve([]),
    item.supplierId ? db.select().from(suppliers).where(eq(suppliers.id, item.supplierId)).limit(1) : Promise.resolve([]),
    db
      .select({ r: materialReservations, job: jobs.number })
      .from(materialReservations)
      .innerJoin(jobs, eq(jobs.id, materialReservations.jobId))
      .where(and(eq(materialReservations.itemId, item.id), eq(materialReservations.status, "active"), inArray(jobs.locationId, locIds.length ? locIds : ["00000000-0000-0000-0000-000000000000"]))),
    db.select({ id: filmProducts.id, name: filmProducts.name }).from(filmProducts).where(eq(filmProducts.orgId, ctx.orgId)).orderBy(asc(filmProducts.position)),
    db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).where(eq(suppliers.orgId, ctx.orgId)).orderBy(asc(suppliers.name)),
  ]);
  const ledger = ledgerRaw.filter((t) => locIds.includes(t.locationId));
  const userIds = Array.from(new Set(ledger.map((t) => t.userId).filter((x): x is string => Boolean(x))));
  const names = userIds.length ? await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, userIds)) : [];
  const rollCodes = new Map(rolls.map((r) => [r.r.id, r.r.code]));
  const lines = summary.filter((s) => s.itemId === item.id);
  const onHand = lines.reduce((s, l) => s + l.qty, 0);
  const value = lines.reduce((s, l) => s + l.value, 0);
  const reservedQty = reserved.reduce((s, r) => s + r.r.quantity, 0);
  const low = item.reorderPoint > 0 && onHand <= item.reorderPoint;
  const isFilm = item.kind === "film";
  const [{ max }] = isFilm ? await db.select({ max: sql<number | null>`max((substring(${filmRolls.code} from 3))::int)` }).from(filmRolls).where(and(eq(filmRolls.orgId, ctx.orgId), sql`${filmRolls.code} ~ '^R-[0-9]+$'`)) : [{ max: null }];
  const locOpts = visibleLocs.map((l) => ({ value: l.id, label: l.name }));
  const rollOpts = rolls.filter((r) => ["in_stock", "in_use"].includes(r.r.status)).map((r) => ({ value: r.r.id, label: `${r.r.code} · ${r.r.remainingFt.toFixed(1)} ft`, locationId: r.r.locationId }));
  const tabs = [
    { key: "ledger", label: "Ledger", count: ledger.length },
    ...(isFilm || rolls.length ? [{ key: "rolls", label: "Rolls", count: rolls.length }] : []),
    { key: "reservations", label: "Reservations", count: reserved.length },
    ...(canUpdate ? [{ key: "edit", label: "Edit" }] : []),
  ].map((t) => ({ ...t, href: `/admin/inventory/items/${item.id}?tab=${t.key}` }));

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Inventory", href: "/admin/inventory" }, { label: item.name }]}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {item.name}
            <Badge>{titleCase(item.kind)}</Badge>
            {low ? <Badge tone="danger">Low stock</Badge> : null}
            {!item.isActive ? <Badge>Inactive</Badge> : null}
          </span>
        }
        description={[item.sku, item.barcode, film?.name, supplier ? `Supplier: ${supplier.name}` : null].filter(Boolean).join(" · ")}
        actions={
          canUpdate ? (
            <>
              <ReceiveDialog title={`Receive ${item.name}`} itemId={item.id} isFilm={isFilm} unit={item.unit} locations={locOpts} showCost={canFin} defaultCost={item.unitCostCents} suggestedCode={`R-${Number(max ?? 100) + 1}`} />
              <AdjustDialog title={`Adjust ${item.name}`} itemId={item.id} locations={locOpts} rolls={rollOpts} canAllowNegative={can(ctx, "inventory.approve")} />
              {locOpts.length > 1 ? <TransferDialog title={`Transfer ${item.name}`} itemId={item.id} locations={locOpts} rolls={rollOpts} /> : null}
            </>
          ) : null
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="On hand" value={formatQty(onHand, item.unit)} hint={visibleLocs.length > 1 ? lines.map((l) => `${visibleLocs.find((x) => x.id === l.locationId)?.name ?? "?"}: ${formatQty(l.qty)}`).join(" · ") || "None" : undefined} />
        <Stat label="Reserved" value={formatQty(reservedQty, item.unit)} hint={`${reserved.length} job${reserved.length === 1 ? "" : "s"}`} />
        <Stat label="Available" value={<span className={onHand - reservedQty < 0 ? "text-danger" : undefined}>{formatQty(onHand - reservedQty, item.unit)}</span>} hint={item.reorderPoint ? `Reorder at ${formatQty(item.reorderPoint)} (qty ${formatQty(item.reorderQty)})` : "No reorder point"} />
        {canFin ? <Stat label="Value" value={formatCents(Math.max(0, value))} hint={`${formatCents(item.unitCostCents)} / ${item.unit} current cost`} /> : <Stat label="Rolls" value={rolls.filter((r) => ["in_stock", "in_use"].includes(r.r.status)).length} />}
      </div>
      <Tabs tabs={tabs} active={tab} />

      {tab === "ledger" ? (
        <DataTable
          rows={ledger}
          rowKey={(t) => t.id}
          empty={<p className="rounded-xl border border-dashed border-border px-5 py-8 text-center text-sm text-muted">No transactions yet.</p>}
          columns={[
            { key: "d", header: "When", cell: (t) => <span className="text-xs text-muted">{formatInTz(t.createdAt, tz, "short")}</span> },
            { key: "t", header: "Type", cell: (t) => TXN_TYPE_LABELS[t.type] ?? t.type },
            { key: "q", header: "Qty", className: "tabular", cell: (t) => <span className={t.quantity > 0 ? "text-success" : undefined}>{t.quantity > 0 ? "+" : ""}{formatQty(t.quantity, item.unit)}</span> },
            { key: "r", header: "Roll", cell: (t) => (t.rollId ? <Link className="font-mono text-xs hover:underline" href={`/admin/inventory/rolls/${t.rollId}`}>{rollCodes.get(t.rollId) ?? "roll"}</Link> : "—") },
            ...(canFin ? [{ key: "c", header: "Cost", className: "tabular text-right", headerClassName: "text-right", cell: (t: (typeof ledger)[number]) => formatCents(t.totalCostCents) }] : []),
            { key: "l", header: "Location", cell: (t) => <span className="text-xs">{visibleLocs.find((l) => l.id === t.locationId)?.name ?? "—"}</span> },
            { key: "ref", header: "Reference", cell: (t) => (t.jobId ? <Link href={`/admin/jobs/${t.jobId}`} className="text-xs hover:underline">Job</Link> : t.purchaseOrderId ? <Link href={`/admin/purchase-orders/${t.purchaseOrderId}`} className="text-xs hover:underline">PO</Link> : "—") },
            { key: "w", header: "By / reason", cell: (t) => <span className="text-xs text-muted">{[names.find((n) => n.id === t.userId)?.name, t.reason].filter(Boolean).join(" · ") || "—"}</span> },
          ]}
        />
      ) : null}

      {tab === "rolls" ? (
        <DataTable
          rows={rolls}
          rowKey={(r) => r.r.id}
          rowHref={(r) => `/admin/inventory/rolls/${r.r.id}`}
          empty={<p className="rounded-xl border border-dashed border-border px-5 py-8 text-center text-sm text-muted">No rolls for this item.</p>}
          columns={[
            { key: "c", header: "Roll", cell: (r) => <span className="font-mono">{r.r.code}</span> },
            { key: "w", header: "Width", cell: (r) => `${r.r.widthIn}"` },
            { key: "rem", header: "Remaining", className: "tabular", cell: (r) => `${r.r.remainingFt.toFixed(1)} / ${r.r.originalLengthFt} ft` },
            { key: "lot", header: "Lot", cell: (r) => r.r.lotNumber ?? "—" },
            { key: "l", header: "Location", cell: (r) => r.loc },
            { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.r.status} /> },
          ]}
        />
      ) : null}

      {tab === "reservations" ? (
        <DataTable
          rows={reserved}
          rowKey={(r) => r.r.id}
          empty={<p className="rounded-xl border border-dashed border-border px-5 py-8 text-center text-sm text-muted">Nothing reserved.</p>}
          columns={[
            { key: "j", header: "Job", cell: (r) => <Link href={`/admin/jobs/${r.r.jobId}`} className="hover:underline">{r.job}</Link> },
            { key: "q", header: "Quantity", cell: (r) => formatQty(r.r.quantity, item.unit) },
            { key: "d", header: "Reserved", cell: (r) => formatInTz(r.r.createdAt, tz, "short") },
          ]}
        />
      ) : null}

      {tab === "edit" && canUpdate ? (
        <Card className="max-w-3xl">
          <CardHeader title="Edit item" />
          <CardBody>
            <ItemForm item={item} films={allFilms.map((f) => ({ value: f.id, label: f.name }))} suppliers={allSuppliers.map((s) => ({ value: s.id, label: s.name }))} showCost={canFin} />
          </CardBody>
        </Card>
      ) : null}

      {tab === "ledger" && film ? (
        <Card className="mt-6">
          <CardHeader title="Film product" />
          <CardBody>
            <DefinitionList items={[{ label: "Product", value: film.name }, { label: "Roll widths", value: film.rollWidthsIn.map((w) => `${w}"`).join(", ") || "—" }, { label: "Standard roll length", value: film.rollLengthFt ? `${film.rollLengthFt} ft` : "—" }, { label: "Shades", value: film.vltOptions.map((v) => `${v}%`).join(", ") || "—" }]} />
          </CardBody>
        </Card>
      ) : null}
    </>
  );
}
