import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { Printer } from "lucide-react";
import { getDb } from "@/lib/db";
import { filmProducts, filmRolls, inventoryItems, inventoryTransactions, jobs, locations, stockLocations, suppliers, users } from "@/lib/db/schema";
import { requireStaff, can, canAccessLocation } from "@/lib/auth/session";
import { getLocations, orgTimezone } from "@/lib/services/core";
import { Card, CardBody, CardHeader, DataTable, DefinitionList, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { TXN_TYPE_LABELS, formatQty } from "@/components/ops/styles";
import { formatCents } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { AdjustDialog, TransferDialog } from "../../panels";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const db = await getDb();
  const [r] = await db.select({ code: filmRolls.code }).from(filmRolls).where(eq(filmRolls.id, id)).limit(1);
  return { title: r ? `Roll ${r.code}` : "Roll" };
}

export default async function RollPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff("inventory.view");
  const { id } = await params;
  const db = await getDb();
  const [row] = await db
    .select({ r: filmRolls, item: inventoryItems, film: filmProducts.name, loc: locations.name, stock: stockLocations.name, supplier: suppliers.name })
    .from(filmRolls)
    .innerJoin(inventoryItems, eq(inventoryItems.id, filmRolls.itemId))
    .innerJoin(locations, eq(locations.id, filmRolls.locationId))
    .leftJoin(filmProducts, eq(filmProducts.id, inventoryItems.filmProductId))
    .leftJoin(stockLocations, eq(stockLocations.id, filmRolls.stockLocationId))
    .leftJoin(suppliers, eq(suppliers.id, filmRolls.supplierId))
    .where(and(eq(filmRolls.id, id), eq(filmRolls.orgId, ctx.orgId)))
    .limit(1);
  if (!row || !canAccessLocation(ctx, row.r.locationId)) notFound();
  const { r } = row;
  const tz = await orgTimezone(db, ctx.orgId);
  const canFin = can(ctx, "financials.view");
  const txns = await db
    .select({ t: inventoryTransactions, job: jobs.number, by: users.name })
    .from(inventoryTransactions)
    .leftJoin(jobs, eq(jobs.id, inventoryTransactions.jobId))
    .leftJoin(users, eq(users.id, inventoryTransactions.userId))
    .where(eq(inventoryTransactions.rollId, r.id))
    .orderBy(desc(inventoryTransactions.createdAt));
  const pct = r.originalLengthFt > 0 ? Math.max(0, Math.min(100, (r.remainingFt / r.originalLengthFt) * 100)) : 0;
  const locs = (await getLocations(db, ctx.orgId, { activeOnly: true, ids: ctx.locationIds })).map((l) => ({ value: l.id, label: l.name }));
  const active = ["in_stock", "in_use"].includes(r.status);
  const rollOpt = [{ value: r.id, label: `${r.code} · ${r.remainingFt.toFixed(1)} ft`, locationId: r.locationId }];

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Inventory", href: "/admin/inventory?tab=rolls" }, { label: `Roll ${r.code}` }]}
        title={
          <span className="flex items-center gap-2">
            <span className="font-mono">{r.code}</span>
            <StatusBadge status={r.status} />
          </span>
        }
        description={`${row.film ?? row.item.name} · ${r.widthIn}" wide · ${row.loc}`}
        actions={
          <>
            <LinkButton href={`/admin/inventory/rolls/${r.id}/label`} size="sm" variant="outline">
              <Printer className="size-4" aria-hidden /> Print label
            </LinkButton>
            {can(ctx, "inventory.update") && active ? (
              <>
                <AdjustDialog trigger="Adjust / damage" title={`Adjust roll ${r.code}`} itemId={r.itemId} locations={locs.filter((l) => l.value === r.locationId)} rolls={rollOpt} defaultRollId={r.id} canAllowNegative={can(ctx, "inventory.approve")} />
                {locs.length > 1 ? <TransferDialog title={`Transfer roll ${r.code}`} itemId={r.itemId} locations={[...locs.filter((l) => l.value === r.locationId), ...locs.filter((l) => l.value !== r.locationId)]} rolls={rollOpt} /> : null}
              </>
            ) : null}
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader title="Remaining" />
          <CardBody>
            <p className="tabular text-3xl font-semibold">
              {r.remainingFt.toFixed(1)} <span className="text-base font-normal text-muted">/ {r.originalLengthFt} ft</span>
            </p>
            <div className="mt-3 h-3 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label="Remaining length">
              <div className={cn("h-full rounded-full", pct < 15 ? "bg-danger" : pct < 40 ? "bg-warning" : "bg-success")} style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-2 text-sm text-muted">{Math.round(pct)}% of the roll left</p>
          </CardBody>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Roll details" />
          <CardBody>
            <DefinitionList
              items={[
                { label: "Item", value: <Link href={`/admin/inventory/items/${r.itemId}`} className="hover:underline">{row.item.name}</Link> },
                { label: "Film product", value: row.film ?? "—" },
                { label: "Width", value: `${r.widthIn}"` },
                { label: "Lot number", value: r.lotNumber ?? "—" },
                { label: "Serial number", value: r.serialNumber ?? "—" },
                { label: "Location", value: [row.loc, row.stock].filter(Boolean).join(" · ") },
                { label: "Supplier", value: row.supplier ?? "—" },
                { label: "Purchased", value: r.purchaseDate ?? "—" },
                ...(canFin ? [{ label: "Roll cost", value: `${formatCents(r.costCents)}${r.originalLengthFt ? ` (${formatCents(Math.round(r.costCents / r.originalLengthFt))}/ft)` : ""}` }] : []),
              ]}
            />
          </CardBody>
        </Card>
      </div>
      <Card className="mt-6">
        <CardHeader title="Roll history" description="Receipts, job usage, waste and adjustments against this roll." />
        <DataTable
          className="rounded-none border-0"
          rows={txns}
          rowKey={(x) => x.t.id}
          empty={<p className="px-5 py-6 text-sm text-muted">No transactions.</p>}
          columns={[
            { key: "d", header: "When", cell: (x) => <span className="text-xs text-muted">{formatInTz(x.t.createdAt, tz, "short")}</span> },
            { key: "t", header: "Type", cell: (x) => TXN_TYPE_LABELS[x.t.type] ?? x.t.type },
            { key: "q", header: "Feet", className: "tabular", cell: (x) => <span className={x.t.quantity > 0 ? "text-success" : undefined}>{x.t.quantity > 0 ? "+" : ""}{formatQty(x.t.quantity)}</span> },
            { key: "j", header: "Job", cell: (x) => (x.t.jobId ? <Link className="hover:underline" href={`/admin/jobs/${x.t.jobId}`}>{x.job}</Link> : "—") },
            ...(canFin ? [{ key: "c", header: "Cost", className: "tabular text-right", headerClassName: "text-right", cell: (x: (typeof txns)[number]) => formatCents(x.t.totalCostCents) }] : []),
            { key: "w", header: "By / reason", cell: (x) => <span className="text-xs text-muted">{[x.by, x.t.reason].filter(Boolean).join(" · ") || "—"}</span> },
          ]}
        />
      </Card>
    </>
  );
}
