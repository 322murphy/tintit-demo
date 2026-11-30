import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, desc, eq, gte, ilike, inArray, lt, or, sql, type SQL } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { filmProducts, filmRolls, inventoryItems, inventoryTransactions, jobs, locations, materialReservations, stockLocations, users } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { getLocations, orgTimezone } from "@/lib/services/core";
import { stockSummary } from "@/lib/services/inventory";
import { Badge, Card, CardBody, CardHeader, DataTable, EmptyState, FilterBar, FilterSelect, PageHeader, Pagination, Stat, StatusBadge, Tabs, pageParam, strParam, withParams } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { INVENTORY_KINDS, TXN_TYPE_LABELS, formatQty } from "@/components/ops/styles";
import { formatCents } from "@/lib/money";
import { addDaysToKey, formatInTz, startOfZonedDay } from "@/lib/dates";
import { cn, titleCase } from "@/lib/utils";
import { CountSheet, PlanningCalculator } from "./panels";

export const metadata: Metadata = { title: "Inventory" };
const TABS = ["stock", "rolls", "ledger", "counts", "planning"] as const;
const LEDGER_PAGE = 50;

export default async function InventoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("inventory.view");
  const params = await searchParams;
  const tab = (TABS as readonly string[]).includes(String(params.tab)) ? String(params.tab) : "stock";
  const db = await getDb();
  const scoped = await scopedLocationIds(ctx);
  const locs = await getLocations(db, ctx.orgId, { activeOnly: true, ids: scoped });
  const canFin = can(ctx, "financials.view");
  const tz = await orgTimezone(db, ctx.orgId);
  const locIds = locs.map((l) => l.id);
  const inLocs = (col: typeof filmRolls.locationId | typeof inventoryTransactions.locationId) => inArray(col, locIds.length ? locIds : ["00000000-0000-0000-0000-000000000000"]);

  const tabs = [
    { key: "stock", label: "Stock" },
    { key: "rolls", label: "Film rolls" },
    { key: "ledger", label: "Ledger" },
    { key: "counts", label: "Counts" },
    { key: "planning", label: "Planning" },
  ].map((t) => ({ ...t, href: `/admin/inventory?tab=${t.key}` }));

  return (
    <>
      <PageHeader
        title="Inventory"
        description={`Ledger-based stock for ${locs.length === 1 ? locs[0].name : `${locs.length} locations`}: film rolls, chemicals, tools and consumables.`}
        actions={
          can(ctx, "inventory.create") ? (
            <LinkButton href="/admin/inventory/items/new" size="sm">
              <Plus className="size-4" aria-hidden /> New item
            </LinkButton>
          ) : null
        }
      />
      <Tabs tabs={tabs} active={tab} />
      {tab === "stock" ? await StockTab() : null}
      {tab === "rolls" ? await RollsTab() : null}
      {tab === "ledger" ? await LedgerTab() : null}
      {tab === "counts" ? await CountsTab() : null}
      {tab === "planning" ? await PlanningTab() : null}
    </>
  );

  async function StockTab() {
    const q = strParam(params.q);
    const kind = strParam(params.kind);
    const low = params.low === "1";
    const where: SQL[] = [eq(inventoryItems.orgId, ctx.orgId)];
    if (params.inactive !== "1") where.push(eq(inventoryItems.isActive, true));
    if (kind) where.push(eq(inventoryItems.kind, kind as never));
    if (q) where.push(or(ilike(inventoryItems.name, `%${q}%`), ilike(inventoryItems.sku, `%${q}%`), ilike(inventoryItems.barcode, `%${q}%`))!);
    const [items, summary, reserved, rollCount] = await Promise.all([
      db.select().from(inventoryItems).where(and(...where)).orderBy(asc(inventoryItems.kind), asc(inventoryItems.name)),
      stockSummary(db, ctx.orgId, locIds),
      db
        .select({ itemId: materialReservations.itemId, qty: sql<number>`sum(${materialReservations.quantity})::float8` })
        .from(materialReservations)
        .innerJoin(jobs, eq(jobs.id, materialReservations.jobId))
        .where(and(eq(materialReservations.orgId, ctx.orgId), eq(materialReservations.status, "active"), inArray(jobs.locationId, locIds.length ? locIds : ["00000000-0000-0000-0000-000000000000"])))
        .groupBy(materialReservations.itemId),
      db.select({ n: sql<number>`count(*)::int` }).from(filmRolls).where(and(eq(filmRolls.orgId, ctx.orgId), inLocs(filmRolls.locationId), inArray(filmRolls.status, ["in_stock", "in_use"]))),
    ]);
    const rows = items
      .map((it) => {
        const lines = summary.filter((s) => s.itemId === it.id);
        const onHand = lines.reduce((s, l) => s + l.qty, 0);
        const res = Number(reserved.find((r) => r.itemId === it.id)?.qty ?? 0);
        return { it, lines, onHand, reserved: res, available: onHand - res, value: lines.reduce((s, l) => s + l.value, 0), low: it.reorderPoint > 0 && onHand <= it.reorderPoint };
      })
      .filter((r) => !low || r.low);
    const totalValue = rows.reduce((s, r) => s + Math.max(0, r.value), 0);
    const lowCount = rows.filter((r) => r.low).length;
    return (
      <>
        <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Active items" value={items.length} />
          <Stat label="Low stock" value={<span className={lowCount ? "text-danger" : undefined}>{lowCount}</span>} hint="At or below reorder point" href={lowCount ? "/admin/inventory?low=1" : undefined} />
          <Stat label="Film rolls on hand" value={rollCount[0]?.n ?? 0} href="/admin/inventory?tab=rolls" />
          {canFin ? <Stat label="Inventory value" value={formatCents(totalValue)} hint="Ledger cost basis" /> : <Stat label="Locations" value={locs.length} />}
        </div>
        <FilterBar path="/admin/inventory" params={params} searchPlaceholder="Name, SKU or barcode…">
          <FilterSelect name="kind" label="Kind" value={kind} options={INVENTORY_KINDS} />
          <label className="flex h-9 items-center gap-2 rounded-lg border border-border-strong bg-surface px-3 text-sm">
            <input type="checkbox" name="low" value="1" defaultChecked={low} className="accent-[var(--brand)]" /> Low stock only
          </label>
        </FilterBar>
        <DataTable
          rows={rows}
          rowKey={(r) => r.it.id}
          rowHref={(r) => `/admin/inventory/items/${r.it.id}`}
          empty={<EmptyState title={q || kind || low ? "No items match" : "No inventory items yet"} description="Add film rolls, chemicals, tools and consumables to track stock and job usage." action={can(ctx, "inventory.create") ? <LinkButton href="/admin/inventory/items/new" size="sm">New item</LinkButton> : undefined} />}
          columns={[
            {
              key: "n",
              header: "Item",
              cell: (r) => (
                <span>
                  <span className="block">{r.it.name}</span>
                  <span className="block text-xs font-normal text-muted">
                    {r.it.sku}
                    {r.it.barcode ? ` · ${r.it.barcode}` : ""}
                  </span>
                </span>
              ),
            },
            { key: "k", header: "Kind", cell: (r) => <Badge>{titleCase(r.it.kind)}</Badge> },
            {
              key: "oh",
              header: "On hand",
              className: "tabular",
              cell: (r) => (
                <div>
                  <span className="font-semibold">{formatQty(r.onHand, r.it.unit)}</span>
                  {locs.length > 1 && r.lines.length ? <span className="block text-[11px] text-muted">{r.lines.map((l) => `${locs.find((x) => x.id === l.locationId)?.name.split(" ")[0] ?? "?"} ${formatQty(l.qty)}`).join(" · ")}</span> : null}
                </div>
              ),
            },
            { key: "rs", header: "Reserved", className: "tabular", cell: (r) => (r.reserved ? formatQty(r.reserved) : <span className="text-faint">—</span>) },
            { key: "av", header: "Available", className: "tabular", cell: (r) => <span className={cn(r.available < 0 && "text-danger")}>{formatQty(r.available)}</span> },
            { key: "ro", header: "Reorder at / qty", className: "tabular text-xs text-muted", cell: (r) => (r.it.reorderPoint ? `${formatQty(r.it.reorderPoint)} / ${formatQty(r.it.reorderQty)}` : "—") },
            ...(canFin ? [{ key: "v", header: "Value", className: "tabular text-right", headerClassName: "text-right", cell: (r: (typeof rows)[number]) => formatCents(Math.max(0, r.value)) }] : []),
            { key: "s", header: "", cell: (r) => (r.low ? <Badge tone="danger">Low stock</Badge> : !r.it.isActive ? <Badge>Inactive</Badge> : null) },
          ]}
        />
      </>
    );
  }

  async function RollsTab() {
    const status = strParam(params.status);
    const q = strParam(params.q);
    const where: SQL[] = [eq(filmRolls.orgId, ctx.orgId), inLocs(filmRolls.locationId)];
    if (status) where.push(eq(filmRolls.status, status as never));
    else if (params.all !== "1") where.push(inArray(filmRolls.status, ["in_stock", "in_use"]));
    if (q) where.push(or(ilike(filmRolls.code, `%${q}%`), ilike(filmRolls.lotNumber, `%${q}%`), ilike(inventoryItems.name, `%${q}%`))!);
    const rows = await db
      .select({ r: filmRolls, item: inventoryItems.name, film: filmProducts.name, loc: locations.name, stock: stockLocations.name })
      .from(filmRolls)
      .innerJoin(inventoryItems, eq(inventoryItems.id, filmRolls.itemId))
      .innerJoin(locations, eq(locations.id, filmRolls.locationId))
      .leftJoin(filmProducts, eq(filmProducts.id, inventoryItems.filmProductId))
      .leftJoin(stockLocations, eq(stockLocations.id, filmRolls.stockLocationId))
      .where(and(...where))
      .orderBy(asc(filmRolls.code));
    return (
      <>
        <FilterBar path="/admin/inventory" params={params} searchPlaceholder="Roll code, lot or product…">
          <input type="hidden" name="tab" value="rolls" />
          <FilterSelect name="status" label="Status" value={status} options={["in_stock", "in_use", "depleted", "damaged", "returned"].map((s) => ({ value: s, label: titleCase(s) }))} />
        </FilterBar>
        <DataTable
          rows={rows}
          rowKey={(r) => r.r.id}
          rowHref={(r) => `/admin/inventory/rolls/${r.r.id}`}
          empty={<EmptyState title="No film rolls" description="Rolls are created when film is received on a purchase order or received manually." />}
          columns={[
            { key: "c", header: "Roll", cell: (r) => <span className="font-mono">{r.r.code}</span> },
            { key: "p", header: "Product", cell: (r) => <span className="text-sm">{r.film ?? r.item}</span> },
            { key: "w", header: "Width", className: "tabular", cell: (r) => `${r.r.widthIn}"` },
            {
              key: "rem",
              header: "Remaining",
              cell: (r) => {
                const pct = r.r.originalLengthFt > 0 ? Math.max(0, Math.min(100, (r.r.remainingFt / r.r.originalLengthFt) * 100)) : 0;
                return (
                  <div className="min-w-36">
                    <div className="tabular text-xs">
                      <span className="font-semibold">{r.r.remainingFt.toFixed(1)}</span> / {r.r.originalLengthFt} ft
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={`${r.r.code} remaining`}>
                      <div className={cn("h-full rounded-full", pct < 15 ? "bg-danger" : pct < 40 ? "bg-warning" : "bg-success")} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              },
            },
            { key: "lot", header: "Lot", cell: (r) => <span className="text-xs">{r.r.lotNumber ?? "—"}</span> },
            { key: "l", header: "Location", cell: (r) => <span className="text-xs text-muted">{[r.loc, r.stock].filter(Boolean).join(" · ")}</span> },
            { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.r.status} /> },
          ]}
        />
      </>
    );
  }

  async function LedgerTab() {
    const page = pageParam(params.page);
    const type = strParam(params.type);
    const itemId = strParam(params.item);
    const locId = strParam(params.location);
    const jobQ = strParam(params.job);
    const from = strParam(params.from);
    const to = strParam(params.to);
    const where: SQL[] = [eq(inventoryTransactions.orgId, ctx.orgId), inLocs(inventoryTransactions.locationId)];
    if (type) where.push(eq(inventoryTransactions.type, type as never));
    if (itemId) where.push(eq(inventoryTransactions.itemId, itemId));
    if (locId && locIds.includes(locId)) where.push(eq(inventoryTransactions.locationId, locId));
    if (jobQ) where.push(ilike(jobs.number, `%${jobQ}%`));
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) where.push(gte(inventoryTransactions.createdAt, startOfZonedDay(from, tz)));
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) where.push(lt(inventoryTransactions.createdAt, startOfZonedDay(addDaysToKey(to, 1), tz)));
    const base = () =>
      db
        .select({ t: inventoryTransactions, item: inventoryItems.name, unit: inventoryItems.unit, roll: filmRolls.code, loc: locations.name, job: jobs.number, by: users.name })
        .from(inventoryTransactions)
        .innerJoin(inventoryItems, eq(inventoryItems.id, inventoryTransactions.itemId))
        .innerJoin(locations, eq(locations.id, inventoryTransactions.locationId))
        .leftJoin(filmRolls, eq(filmRolls.id, inventoryTransactions.rollId))
        .leftJoin(jobs, eq(jobs.id, inventoryTransactions.jobId))
        .leftJoin(users, eq(users.id, inventoryTransactions.userId));
    const [[{ total }], rows, items] = await Promise.all([
      db.select({ total: sql<number>`count(*)::int` }).from(inventoryTransactions).leftJoin(jobs, eq(jobs.id, inventoryTransactions.jobId)).where(and(...where)),
      base().where(and(...where)).orderBy(desc(inventoryTransactions.createdAt)).limit(LEDGER_PAGE).offset((page - 1) * LEDGER_PAGE),
      db.select({ id: inventoryItems.id, name: inventoryItems.name }).from(inventoryItems).where(eq(inventoryItems.orgId, ctx.orgId)).orderBy(asc(inventoryItems.name)),
    ]);
    return (
      <>
        <form action="/admin/inventory" method="get" className="mb-4 flex flex-wrap items-end gap-2">
          <input type="hidden" name="tab" value="ledger" />
          <FilterSelect name="type" label="Type" value={type} options={Object.entries(TXN_TYPE_LABELS).map(([value, label]) => ({ value, label }))} />
          <FilterSelect name="item" label="Item" value={itemId} options={items.map((i) => ({ value: i.id, label: i.name }))} />
          {locs.length > 1 ? <FilterSelect name="location" label="Location" value={locId} options={locs.map((l) => ({ value: l.id, label: l.name }))} /> : null}
          <input name="job" defaultValue={jobQ ?? ""} placeholder="Job #" aria-label="Job number" className="h-9 w-28 rounded-lg border border-border-strong bg-surface px-2 text-sm" />
          <input type="date" name="from" defaultValue={from ?? ""} aria-label="From date" className="h-9 rounded-lg border border-border-strong bg-surface px-2 text-sm" />
          <input type="date" name="to" defaultValue={to ?? ""} aria-label="To date" className="h-9 rounded-lg border border-border-strong bg-surface px-2 text-sm" />
          <button type="submit" className="h-9 rounded-lg bg-surface-3 px-3 text-sm font-medium hover:bg-border">
            Apply
          </button>
          <Link href="/admin/inventory?tab=ledger" className="h-9 px-2 text-sm leading-9 text-muted hover:text-fg">
            Clear
          </Link>
        </form>
        <DataTable
          rows={rows}
          rowKey={(r) => r.t.id}
          empty={<EmptyState title="No transactions match" />}
          columns={[
            { key: "d", header: "When", cell: (r) => <span className="text-xs text-muted">{formatInTz(r.t.createdAt, tz, "short")}</span> },
            { key: "t", header: "Type", cell: (r) => <Badge tone={r.t.quantity > 0 ? "success" : r.t.type === "consume" ? "info" : "warning"}>{TXN_TYPE_LABELS[r.t.type] ?? r.t.type}</Badge> },
            { key: "i", header: "Item", cell: (r) => <Link href={`/admin/inventory/items/${r.t.itemId}`} className="hover:underline">{r.item}</Link> },
            { key: "r", header: "Roll", cell: (r) => (r.roll && r.t.rollId ? <Link href={`/admin/inventory/rolls/${r.t.rollId}`} className="font-mono text-xs hover:underline">{r.roll}</Link> : "—") },
            { key: "q", header: "Qty", className: "tabular", cell: (r) => <span className={r.t.quantity > 0 ? "text-success" : "text-fg"}>{r.t.quantity > 0 ? "+" : ""}{formatQty(r.t.quantity, r.unit)}</span> },
            ...(canFin ? [{ key: "c", header: "Cost", className: "tabular text-right", headerClassName: "text-right", cell: (r: (typeof rows)[number]) => formatCents(r.t.totalCostCents) }] : []),
            { key: "l", header: "Location", cell: (r) => <span className="text-xs">{r.loc}</span> },
            { key: "j", header: "Job / PO", cell: (r) => (r.t.jobId ? <Link href={`/admin/jobs/${r.t.jobId}`} className="text-xs hover:underline">{r.job}</Link> : r.t.purchaseOrderId ? <Link href={`/admin/purchase-orders/${r.t.purchaseOrderId}`} className="text-xs hover:underline">PO</Link> : "—") },
            { key: "w", header: "By / reason", cell: (r) => <span className="text-xs text-muted">{[r.by, r.t.reason].filter(Boolean).join(" · ") || "—"}</span> },
          ]}
        />
        <Pagination path="/admin/inventory" page={page} pageSize={LEDGER_PAGE} total={total} params={params} />
      </>
    );
  }

  async function CountsTab() {
    if (!can(ctx, "inventory.update")) return <EmptyState title="Counting requires inventory update access" />;
    const loc = locs.find((l) => l.id === strParam(params.countLoc)) ?? locs[0];
    if (!loc) return <EmptyState title="No locations" />;
    const [summary, items, rolls] = await Promise.all([
      stockSummary(db, ctx.orgId, [loc.id]),
      db.select().from(inventoryItems).where(and(eq(inventoryItems.orgId, ctx.orgId), eq(inventoryItems.isActive, true))).orderBy(asc(inventoryItems.kind), asc(inventoryItems.name)),
      db
        .select({ r: filmRolls, item: inventoryItems.name })
        .from(filmRolls)
        .innerJoin(inventoryItems, eq(inventoryItems.id, filmRolls.itemId))
        .where(and(eq(filmRolls.orgId, ctx.orgId), eq(filmRolls.locationId, loc.id), inArray(filmRolls.status, ["in_stock", "in_use"])))
        .orderBy(asc(filmRolls.code)),
    ]);
    const lines = [
      ...rolls.map((r) => ({ key: `roll:${r.r.id}:${r.r.itemId}`, label: `Roll ${r.r.code}`, sub: `${r.item} · ${r.r.widthIn}" · lot ${r.r.lotNumber ?? "—"}`, system: Math.round(r.r.remainingFt * 100) / 100, unit: "ft" })),
      ...items.filter((i) => i.kind !== "film").map((i) => ({ key: `item:${i.id}`, label: i.name, sub: `${i.sku} · ${titleCase(i.kind)}`, system: Math.round((summary.find((s) => s.itemId === i.id)?.qty ?? 0) * 100) / 100, unit: i.unit })),
    ];
    return (
      <Card>
        <CardHeader
          title={`Physical count — ${loc.name}`}
          description="Film is counted by roll (remaining feet); other items by unit. Only changed lines are adjusted, each with the reason “Physical count”."
          actions={
            locs.length > 1 ? (
              <nav className="flex rounded-lg border border-border bg-surface p-0.5" aria-label="Count location">
                {locs.map((l) => (
                  <Link key={l.id} href={withParams("/admin/inventory", { tab: "counts", countLoc: l.id })} className={cn("rounded-md px-3 py-1 text-sm", l.id === loc.id ? "bg-surface-3 font-medium" : "text-muted hover:text-fg")}>
                    {l.name}
                  </Link>
                ))}
              </nav>
            ) : null
          }
        />
        <CardBody>
          <CountSheet key={loc.id} locationId={loc.id} lines={lines} />
        </CardBody>
      </Card>
    );
  }

  async function PlanningTab() {
    const films = await db.select().from(filmProducts).where(and(eq(filmProducts.orgId, ctx.orgId), eq(filmProducts.isActive, true))).orderBy(sql`case when ${filmProducts.application} = 'automotive' then 1 else 0 end`, asc(filmProducts.position));
    return (
      <Card>
        <CardHeader title="Material planning" description="Flat-glass layout: each pane uses the narrowest roll that covers its short side plus trim; oversized panes are seamed." />
        <CardBody>
          <PlanningCalculator films={films.filter((f) => f.rollWidthsIn.length).map((f) => ({ id: f.id, name: f.name, rollWidthsIn: f.rollWidthsIn, costPerLinearFtCents: canFin ? f.costPerLinearFtCents : 0 }))} showCost={canFin} />
        </CardBody>
      </Card>
    );
  }
}
