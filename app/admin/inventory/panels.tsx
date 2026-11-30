"use client";

import { useState, useTransition } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { INVENTORY_KINDS, INVENTORY_UNITS, formatQty } from "@/components/ops/styles";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { PlanResult } from "@/lib/services/material-planning";
import { adjustStockAction, planMaterialAction, receiveStockAction, saveItemAction, submitCountAction, transferStockAction } from "./actions";

type Opt = { value: string; label: string };

export function ItemForm({
  item,
  films,
  suppliers,
  showCost,
}: {
  item?: { id: string; name: string; sku: string; barcode: string | null; kind: string; unit: string; filmProductId: string | null; supplierId: string | null; unitCostCents: number; reorderPoint: number; reorderQty: number; isActive: boolean };
  films: Opt[];
  suppliers: Opt[];
  showCost: boolean;
}) {
  const [kind, setKind] = useState(item?.kind ?? "consumable");
  return (
    <ActionForm action={saveItemAction} redirectTo={(s) => (!item && s.data?.id ? `/admin/inventory/items/${String(s.data.id)}` : undefined)} successMessage="Saved.">
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-2">
          {item ? <input type="hidden" name="id" value={item.id} /> : null}
          <Input wrapperClassName="sm:col-span-2" name="name" label="Name" required defaultValue={item?.name} error={fieldError(state, "name")} placeholder={'e.g. Ceramic Series 60" roll'} />
          <Input name="sku" label="SKU" required defaultValue={item?.sku} className="uppercase" error={fieldError(state, "sku")} />
          <Input name="barcode" label="Barcode" defaultValue={item?.barcode ?? ""} hint="Scanned on receiving and counts" />
          <Select name="kind" label="Kind" value={kind} onChange={(e) => setKind(e.target.value)} options={INVENTORY_KINDS} />
          <Select name="unit" label="Unit" defaultValue={item?.unit ?? (kind === "film" ? "ft" : "each")} options={INVENTORY_UNITS} />
          <Select name="filmProductId" label="Film product" defaultValue={item?.filmProductId ?? ""} placeholder={kind === "film" ? "Choose the film…" : "Not film"} options={films} error={fieldError(state, "filmProductId")} />
          <Select name="supplierId" label="Preferred supplier" defaultValue={item?.supplierId ?? ""} placeholder="—" options={suppliers} error={fieldError(state, "supplierId")} />
          {showCost ? <Input name="unitCost" label={`Unit cost ($ per ${item?.unit ?? "unit"})`} inputMode="decimal" defaultValue={item ? (item.unitCostCents / 100).toFixed(2) : ""} error={fieldError(state, "unitCost")} /> : <input type="hidden" name="unitCost" value="" />}
          <div className="grid grid-cols-2 gap-3">
            <Input name="reorderPoint" type="number" step="any" min="0" label="Reorder point" defaultValue={item?.reorderPoint ?? 0} error={fieldError(state, "reorderPoint")} />
            <Input name="reorderQty" type="number" step="any" min="0" label="Reorder qty" defaultValue={item?.reorderQty ?? 0} error={fieldError(state, "reorderQty")} />
          </div>
          {item ? <Checkbox name="isActive" label="Active" hint="Inactive items are hidden from job usage and new orders." defaultChecked={item.isActive} /> : null}
          <div className="sm:col-span-2">
            <SubmitButton pendingLabel="Saving…">{item ? "Save item" : "Create item"}</SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}

export function AdjustForm({ itemId, locations, rolls, canAllowNegative, defaultRollId, onDone }: { itemId: string; locations: Opt[]; rolls: (Opt & { locationId: string })[]; canAllowNegative: boolean; defaultRollId?: string; onDone?: () => void }) {
  const [loc, setLoc] = useState(rolls.find((r) => r.value === defaultRollId)?.locationId ?? locations[0]?.value ?? "");
  return (
    <ActionForm action={adjustStockAction} onSuccess={onDone}>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="itemId" value={itemId} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Select name="type" label="Type" options={[{ value: "adjust", label: "Adjustment (+/−)" }, { value: "damage", label: "Damage" }, { value: "waste", label: "Waste" }, { value: "return", label: "Return to supplier" }]} />
            <Select name="locationId" label="Location" value={loc} onChange={(e) => setLoc(e.target.value)} options={locations} error={fieldError(state, "locationId")} />
          </div>
          {rolls.length ? <Select name="rollId" label="Roll (film)" defaultValue={defaultRollId ?? ""} placeholder="Item-level (no roll)" options={rolls.filter((r) => r.locationId === loc)} error={fieldError(state, "rollId")} /> : null}
          <Input name="quantity" type="number" step="any" label="Quantity" required hint="Adjustments are signed (use −5 to remove). Damage, waste and returns always reduce stock." error={fieldError(state, "quantity")} />
          <Textarea name="reason" label="Reason" required rows={2} error={fieldError(state, "reason")} placeholder="Recount after spill; roll edge damaged in transit…" />
          {canAllowNegative ? <Checkbox name="allowNegative" label="Allow stock to go negative" hint="Only for correcting ledger errors. Audited." /> : null}
          <SubmitButton pendingLabel="Saving…">Post adjustment</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function TransferForm({ itemId, locations, rolls, onDone }: { itemId: string; locations: Opt[]; rolls: (Opt & { locationId: string })[]; onDone?: () => void }) {
  const [from, setFrom] = useState(locations[0]?.value ?? "");
  const fromRolls = rolls.filter((r) => r.locationId === from);
  return (
    <ActionForm action={transferStockAction} onSuccess={onDone}>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="itemId" value={itemId} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Select name="fromLocationId" label="From" value={from} onChange={(e) => setFrom(e.target.value)} options={locations} />
            <Select name="toLocationId" label="To" defaultValue={locations.find((l) => l.value !== from)?.value} options={locations} error={fieldError(state, "toLocationId")} />
          </div>
          {rolls.length ? <Select name="rollId" label="Whole roll" placeholder={fromRolls.length ? "Not a roll — enter quantity" : "No rolls at this location"} options={fromRolls} error={fieldError(state, "rollId")} /> : null}
          <Input name="quantity" type="number" step="any" min="0" label="Quantity" hint={rolls.length ? "Leave blank when moving a whole roll." : undefined} error={fieldError(state, "quantity")} />
          <SubmitButton pendingLabel="Transferring…">Transfer</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function ReceiveForm({ itemId, isFilm, unit, locations, showCost, defaultCost, suggestedCode, onDone }: { itemId: string; isFilm: boolean; unit: string; locations: Opt[]; showCost: boolean; defaultCost: number; suggestedCode: string; onDone?: () => void }) {
  return (
    <ActionForm action={receiveStockAction} onSuccess={onDone}>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="itemId" value={itemId} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Select name="locationId" label="Location" options={locations} />
            <Input name="quantity" type="number" step="any" min="0" label={`Quantity (${unit})`} required error={fieldError(state, "quantity")} />
          </div>
          {showCost ? <Input name="unitCost" label={`Unit cost ($/${unit})`} inputMode="decimal" defaultValue={(defaultCost / 100).toFixed(2)} error={fieldError(state, "unitCost")} /> : <input type="hidden" name="unitCost" value="" />}
          {isFilm ? (
            <div className="grid gap-3 rounded-lg bg-surface-2 p-3 sm:grid-cols-3">
              <Input name="rollCode" label="New roll code" defaultValue={suggestedCode} hint="Creates a tracked roll" />
              <Input name="rollWidthIn" type="number" step="any" label="Width (in)" defaultValue="60" />
              <Input name="lotNumber" label="Lot #" />
            </div>
          ) : null}
          <Input name="reason" label="Reason" required placeholder="Walk-in purchase; supplier sample; found in storage…" error={fieldError(state, "reason")} />
          <SubmitButton pendingLabel="Receiving…">Receive stock</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

/** Dialog wrappers so server pages can open these forms (render-prop children can't cross the server boundary). */
export function AdjustDialog({ title, trigger = "Adjust", ...props }: Omit<React.ComponentProps<typeof AdjustForm>, "onDone"> & { title: string; trigger?: string }) {
  return (
    <Dialog trigger={trigger} title={title} description="Every adjustment needs a reason and is audited.">
      {(close) => <AdjustForm {...props} onDone={close} />}
    </Dialog>
  );
}

export function TransferDialog({ title, ...props }: Omit<React.ComponentProps<typeof TransferForm>, "onDone"> & { title: string }) {
  return (
    <Dialog trigger="Transfer" title={title} description="Moves stock (or a whole roll) between locations.">
      {(close) => <TransferForm {...props} onDone={close} />}
    </Dialog>
  );
}

export function ReceiveDialog({ title, ...props }: Omit<React.ComponentProps<typeof ReceiveForm>, "onDone"> & { title: string }) {
  return (
    <Dialog trigger="Receive" title={title} description="Stock arriving without a purchase order.">
      {(close) => <ReceiveForm {...props} onDone={close} />}
    </Dialog>
  );
}

type CountLine = { key: string; label: string; sub: string; system: number; unit: string };

export function CountSheet({ locationId, lines }: { locationId: string; lines: CountLine[] }) {
  const [counted, setCounted] = useState<Record<string, string>>({});
  const changed = lines.filter((l) => counted[l.key] !== undefined && counted[l.key] !== "" && Math.abs(Number(counted[l.key]) - l.system) > 0.0001).length;
  return (
    <ActionForm action={submitCountAction} onSuccess={() => setCounted({})} showStatus={false}>
      {(state) => {
        const variances = (state.ok ? (state.data?.variances as { label: string; before: number; after: number; diff: number }[] | undefined) : undefined) ?? [];
        return (
          <div className="space-y-4">
            <input type="hidden" name="locationId" value={locationId} />
            {state.at && state.ok ? (
              <div className="rounded-xl border border-success/40 bg-success-bg p-4">
                <p className="font-semibold text-success">{state.message}</p>
                {variances.length ? (
                  <table className="mt-3 w-full text-sm">
                    <thead className="text-xs text-muted">
                      <tr>
                        <th className="text-left font-medium">Line</th>
                        <th className="text-right font-medium">System</th>
                        <th className="text-right font-medium">Counted</th>
                        <th className="text-right font-medium">Variance</th>
                      </tr>
                    </thead>
                    <tbody className="tabular">
                      {variances.map((v) => (
                        <tr key={v.label}>
                          <td className="py-1">{v.label}</td>
                          <td className="py-1 text-right">{formatQty(v.before)}</td>
                          <td className="py-1 text-right">{formatQty(v.after)}</td>
                          <td className={cn("py-1 text-right font-semibold", v.diff < 0 ? "text-danger" : "text-success")}>
                            {v.diff > 0 ? "+" : ""}
                            {formatQty(v.diff)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
              </div>
            ) : null}
            {state.at && !state.ok && state.error ? <p className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">{state.error}</p> : null}
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="bg-surface-2 text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-4 py-2 text-left font-medium">Item / roll</th>
                    <th className="px-4 py-2 text-right font-medium">System</th>
                    <th className="w-40 px-4 py-2 text-right font-medium">Counted</th>
                    <th className="px-4 py-2 text-right font-medium">Variance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {lines.map((l) => {
                    const v = counted[l.key];
                    const diff = v !== undefined && v !== "" ? Number(v) - l.system : null;
                    return (
                      <tr key={l.key}>
                        <td className="px-4 py-2">
                          <p className="font-medium">{l.label}</p>
                          <p className="text-xs text-muted">{l.sub}</p>
                        </td>
                        <td className="tabular px-4 py-2 text-right">{formatQty(l.system, l.unit)}</td>
                        <td className="px-4 py-2">
                          <input name={l.key} type="number" step="any" min="0" inputMode="decimal" value={v ?? ""} onChange={(e) => setCounted((c) => ({ ...c, [l.key]: e.target.value }))} aria-label={`Counted ${l.label}`} className="h-9 w-full rounded-lg border border-border-strong bg-surface px-2 text-right text-sm" />
                        </td>
                        <td className={cn("tabular px-4 py-2 text-right", diff === null ? "text-faint" : Math.abs(diff) < 0.0001 ? "text-muted" : diff < 0 ? "font-semibold text-danger" : "font-semibold text-success")}>
                          {diff === null ? "—" : `${diff > 0 ? "+" : ""}${formatQty(Math.round(diff * 100) / 100)}`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <Input wrapperClassName="min-w-64 flex-1" name="note" label="Count note" placeholder="Monthly count — Priya" />
              <SubmitButton pendingLabel="Posting count…" disabled={changed === 0 && !lines.some((l) => counted[l.key])}>
                Submit count{changed ? ` (${changed} variance${changed === 1 ? "" : "s"})` : ""}
              </SubmitButton>
            </div>
          </div>
        );
      }}
    </ActionForm>
  );
}

type Win = { label: string; widthIn: string; heightIn: string; quantity: string };

export function PlanningCalculator({ films, showCost }: { films: { id: string; name: string; rollWidthsIn: number[]; costPerLinearFtCents: number }[]; showCost: boolean }) {
  const [rows, setRows] = useState<Win[]>([
    { label: "Living room", widthIn: "96", heightIn: "60", quantity: "2" },
    { label: "Kitchen", widthIn: "36", heightIn: "48", quantity: "3" },
  ]);
  const [filmId, setFilmId] = useState(films[0]?.id ?? "");
  const film = films.find((f) => f.id === filmId);
  const [widths, setWidths] = useState((films[0]?.rollWidthsIn ?? [60]).join(", "));
  const [cost, setCost] = useState(films[0] ? (films[0].costPerLinearFtCents / 100).toFixed(2) : "0.00");
  const [waste, setWaste] = useState("10");
  const [trim, setTrim] = useState("1");
  const [res, setRes] = useState<{ film: string; result: Omit<PlanResult, "estimatedCostCents"> & { estimatedCostCents: number | null } } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const pickFilm = (id: string) => {
    setFilmId(id);
    const f = films.find((x) => x.id === id);
    if (f) {
      setWidths(f.rollWidthsIn.join(", ") || "60");
      setCost((f.costPerLinearFtCents / 100).toFixed(2));
    }
  };
  const update = (i: number, k: keyof Win, v: string) => setRows((r) => r.map((row, idx) => (idx === i ? { ...row, [k]: v } : row)));
  const calc = () =>
    start(async () => {
      setErr(null);
      const out = await planMaterialAction({
        windows: rows.map((r) => ({ label: r.label, widthIn: Number(r.widthIn), heightIn: Number(r.heightIn), quantity: Number(r.quantity) })),
        filmProductId: filmId || null,
        rollWidthsIn: widths.split(/[,\s]+/).map(Number).filter((n) => n > 0),
        costPerLinearFtCents: Math.round(Number(cost) * 100) || 0,
        wastePct: Number(waste) || 0,
        trimIn: Number(trim) || 0,
      });
      if (!out.ok) {
        setErr(out.error);
        setRes(null);
      } else setRes({ film: out.film, result: out.result });
    });

  return (
    <div className="grid gap-6 xl:grid-cols-5">
      <div className="space-y-4 xl:col-span-2">
        <div className="grid gap-3 sm:grid-cols-2">
          <Select wrapperClassName="sm:col-span-2" label="Film product" value={filmId} onChange={(e) => pickFilm(e.target.value)} placeholder="Custom film" options={films.map((f) => ({ value: f.id, label: f.name }))} />
          <Input label="Roll widths (in)" value={widths} onChange={(e) => setWidths(e.target.value)} hint={film ? `From ${film.name}` : "Comma separated"} />
          {showCost ? <Input label="Cost per linear ft ($)" value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" /> : null}
          <Input label="Waste allowance (%)" type="number" min="0" max="100" value={waste} onChange={(e) => setWaste(e.target.value)} />
          <Input label="Trim allowance per edge (in)" type="number" min="0" max="12" step="0.25" value={trim} onChange={(e) => setTrim(e.target.value)} />
        </div>
        <div className="space-y-2">
          <p className="text-sm font-semibold">Windows</p>
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_70px_70px_56px_auto] items-end gap-2">
              <Input aria-label="Label" placeholder="Room / pane" value={r.label} onChange={(e) => update(i, "label", e.target.value)} />
              <Input aria-label="Width (in)" placeholder="W in" type="number" min="0" step="any" value={r.widthIn} onChange={(e) => update(i, "widthIn", e.target.value)} />
              <Input aria-label="Height (in)" placeholder="H in" type="number" min="0" step="any" value={r.heightIn} onChange={(e) => update(i, "heightIn", e.target.value)} />
              <Input aria-label="Quantity" placeholder="Qty" type="number" min="1" value={r.quantity} onChange={(e) => update(i, "quantity", e.target.value)} />
              <button type="button" onClick={() => setRows((x) => x.filter((_, idx) => idx !== i))} className="mb-1 rounded p-1.5 text-muted hover:text-danger" aria-label="Remove window">
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setRows((x) => [...x, { label: "", widthIn: "", heightIn: "", quantity: "1" }])}>
              <Plus className="size-4" aria-hidden /> Add window
            </Button>
            <Button size="sm" onClick={calc} disabled={pending}>
              {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} Calculate
            </Button>
          </div>
          {err ? <p className="text-sm text-danger">{err}</p> : null}
        </div>
        <p className="rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted">Automotive pattern-cutting software: integration-ready, not connected.</p>
      </div>
      <div className="xl:col-span-3">
        {res ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Metric label="Linear ft (with waste)" value={formatQty(res.result.linearFtWithWaste)} />
              <Metric label="Glass area" value={`${formatQty(res.result.glassSqft)} sq ft`} />
              <Metric label="Layout efficiency" value={`${res.result.layoutEfficiencyPct}%`} hint="Glass ÷ film used" />
              <Metric label={res.result.estimatedCostCents === null ? "Seams" : "Est. material cost"} value={res.result.estimatedCostCents === null ? String(res.result.seams) : formatCents(res.result.estimatedCostCents)} hint={res.result.estimatedCostCents === null ? undefined : `${res.result.seams} seam${res.result.seams === 1 ? "" : "s"}`} />
            </div>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[620px] text-sm">
                <thead className="bg-surface-2 text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">Window</th>
                    <th className="px-3 py-2 text-right font-medium">Size</th>
                    <th className="px-3 py-2 text-right font-medium">Qty</th>
                    <th className="px-3 py-2 text-right font-medium">Roll</th>
                    <th className="px-3 py-2 text-right font-medium">Strips</th>
                    <th className="px-3 py-2 text-right font-medium">Cut length</th>
                    <th className="px-3 py-2 text-right font-medium">Linear ft</th>
                  </tr>
                </thead>
                <tbody className="tabular divide-y divide-border">
                  {res.result.lines.map((l, i) => (
                    <tr key={i}>
                      <td className="px-3 py-2">{l.label || `Window ${i + 1}`}</td>
                      <td className="px-3 py-2 text-right">
                        {l.widthIn}&quot; × {l.heightIn}&quot;
                      </td>
                      <td className="px-3 py-2 text-right">{l.quantity}</td>
                      <td className="px-3 py-2 text-right">{l.rollWidthIn}&quot;</td>
                      <td className={cn("px-3 py-2 text-right", l.strips > 1 && "font-semibold text-warning")}>{l.strips}</td>
                      <td className="px-3 py-2 text-right">{l.cutLengthIn}&quot;</td>
                      <td className="px-3 py-2 text-right">{formatQty(l.linearFt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="text-sm text-muted">
              By roll width: {res.result.byRollWidth.map((b) => `${b.rollWidthIn}" — ${formatQty(b.linearFt)} ft`).join(" · ")}. Before waste {formatQty(res.result.linearFtBeforeWaste)} ft.
              {res.result.seams ? <span className="text-warning"> Seamed panes need customer approval and a glass-compatibility check.</span> : null}
            </div>
          </div>
        ) : (
          <div className="flex h-full min-h-48 items-center justify-center rounded-xl border border-dashed border-border-strong p-6 text-center text-sm text-muted">Enter window sizes and press Calculate to see roll widths, linear feet, seams and layout efficiency.</div>
        )}
      </div>
    </div>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-3">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted">{label}</p>
      <p className="tabular mt-1 text-xl font-semibold">{value}</p>
      {hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}
