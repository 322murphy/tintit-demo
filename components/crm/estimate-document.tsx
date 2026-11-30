import type { getEstimateFull } from "@/lib/services/estimates";
import { formatCents } from "@/lib/money";
import { FILM_TECHNOLOGY_LABELS } from "@/lib/catalog/coverage";
import { cn } from "@/lib/utils";

type Full = Awaited<ReturnType<typeof getEstimateFull>>;
type Option = Full["options"][number];

export function formatDuration(min: number) {
  if (!min) return "—";
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
}

type Costs = { materialCents: number; laborCents: number; equipmentCents: number; travelCents: number; removalCents: number; overheadCents: number; totalCostCents: number };

function CostBreakdown({ o }: { o: Option }) {
  const meta = o.meta as { costs?: Costs; marginCents?: number; totalSqft?: number; laborHours?: number; materialLinearFt?: number; minimumApplied?: boolean };
  if (!meta.costs) return null;
  const c = meta.costs;
  const rows: [string, number][] = [
    ["Material", c.materialCents],
    ["Labor", c.laborCents],
    ["Equipment / access", c.equipmentCents],
    ["Travel", c.travelCents],
    ["Removal", c.removalCents],
    ["Overhead", c.overheadCents],
  ];
  const margin = meta.marginCents ?? 0;
  const marginPct = o.subtotalCents ? Math.round((margin / o.subtotalCents) * 1000) / 10 : 0;
  return (
    <div className="no-print mt-4 rounded-lg border border-dashed border-border-strong bg-surface-2 p-3 text-xs">
      <p className="mb-2 font-semibold uppercase tracking-wide text-muted">Internal cost breakdown · staff only</p>
      <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between">
            <span className="text-muted">{k}</span>
            <span className="tabular">{formatCents(v)}</span>
          </div>
        ))}
        <div className="flex justify-between font-semibold">
          <span>Total cost</span>
          <span className="tabular">{formatCents(c.totalCostCents)}</span>
        </div>
        <div className={cn("flex justify-between font-semibold", margin < 0 ? "text-danger" : "text-success")}>
          <span>Margin</span>
          <span className="tabular">
            {formatCents(margin)} ({marginPct}%)
          </span>
        </div>
      </div>
      <p className="mt-2 text-muted">
        {meta.totalSqft != null ? `${meta.totalSqft} sq ft` : ""}
        {meta.materialLinearFt != null ? ` · ${meta.materialLinearFt} linear ft film incl. waste` : ""}
        {meta.laborHours != null ? ` · ${meta.laborHours} labor hours` : ""}
        {meta.minimumApplied ? " · minimum project charge applied" : ""}
      </p>
    </div>
  );
}

export function EstimateOptionCard({ o, showCosts, print }: { o: Option; showCosts: boolean; print?: boolean }) {
  const film = o.film;
  const meta = o.meta as { vlt?: number | null; appliedPackage?: string | null };
  return (
    <section className={cn("break-inside-avoid rounded-xl border p-4 sm:p-5", o.isRecommended ? "border-brand ring-1 ring-brand/40" : "border-border", print && "border-neutral-300 ring-0")}>
      <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-base font-semibold">
            {o.name}
            {o.isRecommended ? <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", print ? "bg-neutral-900 text-white" : "bg-brand text-brand-ink")}>Recommended</span> : null}
          </h3>
          {o.description ? <p className="mt-0.5 text-sm text-muted">{o.description}</p> : null}
          {film ? (
            <p className="mt-0.5 text-xs text-muted">
              {FILM_TECHNOLOGY_LABELS[film.technology] ?? film.technology}
              {meta.vlt ? ` · ${meta.vlt}% VLT` : ""}
              {film.warrantyLabel ? ` · ${film.warrantyLabel}` : ""}
            </p>
          ) : null}
        </div>
        <p className="tabular text-right text-xl font-semibold">{formatCents(o.totalCents)}</p>
      </header>
      <div className="overflow-x-auto scroll-thin">
        <table className="w-full min-w-[460px] text-sm">
          <thead className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="py-1.5 font-medium">Item</th>
              <th className="w-16 py-1.5 text-right font-medium">Qty</th>
              <th className="w-24 py-1.5 text-right font-medium">Unit</th>
              <th className="w-24 py-1.5 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {o.items.map((i) => (
              <tr key={i.id} className={i.totalCents < 0 ? "text-success" : undefined}>
                <td className="py-1.5 pr-2">
                  {i.description}
                  {!i.taxable && i.totalCents > 0 ? <span className="ml-1 text-xs text-faint">(non-taxable)</span> : null}
                </td>
                <td className="tabular py-1.5 text-right">{Number.isInteger(i.quantity) ? i.quantity : i.quantity.toFixed(1)}</td>
                <td className="tabular py-1.5 text-right">{formatCents(i.unitPriceCents)}</td>
                <td className="tabular py-1.5 text-right">{formatCents(i.totalCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="tabular ml-auto mt-3 grid max-w-xs grid-cols-2 gap-x-4 gap-y-0.5 text-sm">
        <dt className="text-muted">Subtotal</dt>
        <dd className="text-right">{formatCents(o.subtotalCents)}</dd>
        {o.discountCents ? (
          <>
            <dt className="text-muted">Discounts{meta.appliedPackage ? ` (${meta.appliedPackage})` : ""}</dt>
            <dd className="text-right text-success">−{formatCents(o.discountCents)}</dd>
          </>
        ) : null}
        <dt className="text-muted">Tax</dt>
        <dd className="text-right">{formatCents(o.taxCents)}</dd>
        <dt className="border-t border-border pt-1 font-semibold">Total</dt>
        <dd className="border-t border-border pt-1 text-right font-semibold">{formatCents(o.totalCents)}</dd>
        {o.depositCents ? (
          <>
            <dt className="text-muted">Deposit to book</dt>
            <dd className="text-right">{formatCents(o.depositCents)}</dd>
          </>
        ) : null}
        <dt className="text-muted">Estimated time</dt>
        <dd className="text-right">{formatDuration(o.durationMin)}</dd>
      </dl>
      {showCosts && !print ? <CostBreakdown o={o} /> : null}
    </section>
  );
}
