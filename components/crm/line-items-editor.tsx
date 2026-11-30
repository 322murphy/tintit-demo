"use client";

import { useState } from "react";
import { Plus, Trash2, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { inputClass } from "@/components/ui/field";
import { allocateProportionally, applyBps, dollarsToCents, formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";

export type EditorItem = { description: string; quantity: number; unitPriceCents: number; taxable: boolean };
export type EditorOptionInit = { name: string; description?: string | null; isRecommended?: boolean; discountCents?: number; items: EditorItem[] };

type ItemState = { key: number; description: string; quantity: string; unitPrice: string; taxable: boolean };
type OptionState = { key: number; name: string; description: string; discount: string; isRecommended: boolean; items: ItemState[] };

let seq = 0;
const nextKey = () => ++seq;
const money = (cents: number) => (cents / 100).toFixed(2);

function parseMoney(v: string): number | null {
  try {
    const c = dollarsToCents(v.trim() || "0");
    return Number.isFinite(c) ? c : null;
  } catch {
    return null;
  }
}

const blankItem = (): ItemState => ({ key: nextKey(), description: "", quantity: "1", unitPrice: "", taxable: true });

function toState(init: EditorOptionInit[]): OptionState[] {
  const src = init.length ? init : [{ name: "Option A", isRecommended: true, items: [] }];
  return src.map((o, i) => ({
    key: nextKey(),
    name: o.name,
    description: o.description ?? "",
    discount: o.discountCents ? money(o.discountCents) : "",
    isRecommended: o.isRecommended ?? i === 0,
    items: o.items.length ? o.items.map((it) => ({ key: nextKey(), description: it.description, quantity: String(Math.round(it.quantity * 100) / 100), unitPrice: money(it.unitPriceCents), taxable: it.taxable })) : [blankItem()],
  }));
}

function totals(o: OptionState, taxRateBps: number) {
  const lines = o.items.map((i) => {
    const qty = Number(i.quantity);
    const unit = parseMoney(i.unitPrice);
    return { total: Number.isFinite(qty) && unit !== null ? Math.round(qty * unit) : 0, taxable: i.taxable, valid: Number.isFinite(qty) && qty > 0 && unit !== null && unit >= 0 && i.description.trim().length > 0 };
  });
  const subtotal = lines.reduce((s, l) => s + l.total, 0);
  const discount = Math.min(subtotal, Math.max(0, parseMoney(o.discount) ?? 0));
  const positive = lines.filter((l) => l.total > 0);
  const shares = allocateProportionally(discount, positive.map((l) => l.total));
  const taxable = positive.reduce((s, l, i) => s + (l.taxable ? l.total - shares[i] : 0), 0);
  const tax = applyBps(Math.max(0, taxable), taxRateBps);
  return { subtotal, discount, tax, total: subtotal - discount + tax, lines };
}

/**
 * Multi-option line-item editor. Serializes to JSON in a hidden input
 * (`name`) consumed by manual-estimate and revision actions.
 */
export function LineItemsEditor({ initial = [], taxRateBps, name = "options", error }: { initial?: EditorOptionInit[]; taxRateBps: number; name?: string; error?: string }) {
  const [options, setOptions] = useState<OptionState[]>(() => toState(initial));

  const update = (key: number, patch: Partial<OptionState>) => setOptions((os) => os.map((o) => (o.key === key ? { ...o, ...patch } : o)));
  const updateItem = (ok: number, ik: number, patch: Partial<ItemState>) => setOptions((os) => os.map((o) => (o.key === ok ? { ...o, items: o.items.map((i) => (i.key === ik ? { ...i, ...patch } : i)) } : o)));
  const setRecommended = (key: number) => setOptions((os) => os.map((o) => ({ ...o, isRecommended: o.key === key })));
  const removeOption = (key: number) =>
    setOptions((os) => {
      const next = os.filter((o) => o.key !== key);
      if (next.length && !next.some((o) => o.isRecommended)) next[0] = { ...next[0], isRecommended: true };
      return next;
    });

  const serialized = JSON.stringify(
    options.map((o) => ({
      name: o.name.trim(),
      description: o.description.trim() || null,
      isRecommended: o.isRecommended,
      discountCents: parseMoney(o.discount) ?? -1,
      items: o.items
        .filter((i) => i.description.trim() || i.unitPrice.trim())
        .map((i) => ({ description: i.description.trim(), quantity: Number(i.quantity), unitPriceCents: parseMoney(i.unitPrice) ?? -1, taxable: i.taxable })),
    })),
  );

  return (
    <div className="space-y-4">
      <input type="hidden" name={name} value={serialized} />
      {options.map((o, idx) => {
        const t = totals(o, taxRateBps);
        return (
          <fieldset key={o.key} className={cn("rounded-xl border p-4", o.isRecommended ? "border-brand/60 bg-brand/5" : "border-border")}>
            <legend className="sr-only">Option {idx + 1}</legend>
            <div className="mb-3 flex flex-wrap items-end gap-3">
              <label className="min-w-[200px] flex-1 text-xs text-muted">
                <span className="mb-1 block font-medium">Option name</span>
                <input value={o.name} onChange={(e) => update(o.key, { name: e.target.value })} required maxLength={120} className={inputClass} placeholder="e.g. Ceramic — full vehicle" />
              </label>
              <label className="flex items-center gap-2 pb-2 text-sm">
                <input type="radio" name={`${name}-recommended`} checked={o.isRecommended} onChange={() => setRecommended(o.key)} className="size-4 accent-[var(--brand)]" />
                <Star className={cn("size-4", o.isRecommended ? "text-brand" : "text-faint")} aria-hidden /> Recommended
              </label>
              {options.length > 1 ? (
                <Button variant="ghost" size="sm" onClick={() => removeOption(o.key)} aria-label={`Remove option ${o.name || idx + 1}`}>
                  <Trash2 className="size-4 text-danger" aria-hidden />
                </Button>
              ) : null}
            </div>
            <label className="mb-3 block text-xs text-muted">
              <span className="mb-1 block font-medium">Description (optional)</span>
              <input value={o.description} onChange={(e) => update(o.key, { description: e.target.value })} maxLength={1000} className={inputClass} placeholder="Shown under the option name" />
            </label>
            <div className="overflow-x-auto scroll-thin">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="pb-1 font-medium">Description</th>
                    <th className="w-20 pb-1 font-medium">Qty</th>
                    <th className="w-28 pb-1 font-medium">Unit price</th>
                    <th className="w-16 pb-1 text-center font-medium">Tax</th>
                    <th className="w-24 pb-1 text-right font-medium">Line total</th>
                    <th className="w-8" />
                  </tr>
                </thead>
                <tbody>
                  {o.items.map((i, li) => {
                    const line = t.lines[li];
                    const unitBad = i.unitPrice.trim() !== "" && parseMoney(i.unitPrice) === null;
                    return (
                      <tr key={i.key} className="align-top">
                        <td className="py-1 pr-2">
                          <input value={i.description} onChange={(e) => updateItem(o.key, i.key, { description: e.target.value })} maxLength={300} aria-label="Line description" className={cn(inputClass, "py-1.5")} placeholder="Service or material" />
                        </td>
                        <td className="py-1 pr-2">
                          <input value={i.quantity} onChange={(e) => updateItem(o.key, i.key, { quantity: e.target.value })} inputMode="decimal" aria-label="Quantity" className={cn(inputClass, "py-1.5 text-right")} aria-invalid={!(Number(i.quantity) > 0) || undefined} />
                        </td>
                        <td className="py-1 pr-2">
                          <input value={i.unitPrice} onChange={(e) => updateItem(o.key, i.key, { unitPrice: e.target.value })} inputMode="decimal" aria-label="Unit price in dollars" className={cn(inputClass, "py-1.5 text-right")} placeholder="0.00" aria-invalid={unitBad || undefined} />
                        </td>
                        <td className="py-1 text-center">
                          <input type="checkbox" checked={i.taxable} onChange={(e) => updateItem(o.key, i.key, { taxable: e.target.checked })} aria-label="Taxable" className="mt-2 size-4 accent-[var(--brand)]" />
                        </td>
                        <td className="tabular py-1 pt-2.5 text-right">{formatCents(line?.total ?? 0)}</td>
                        <td className="py-1 pl-1">
                          <button type="button" onClick={() => update(o.key, { items: o.items.length > 1 ? o.items.filter((x) => x.key !== i.key) : [blankItem()] })} className="mt-1 rounded p-1 text-muted hover:text-danger" aria-label="Remove line">
                            <Trash2 className="size-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
              <Button variant="outline" size="xs" onClick={() => update(o.key, { items: [...o.items, blankItem()] })}>
                <Plus className="size-3.5" aria-hidden /> Add line
              </Button>
              <dl className="tabular grid min-w-[240px] grid-cols-2 gap-x-4 gap-y-1 text-sm">
                <dt className="text-muted">Subtotal</dt>
                <dd className="text-right">{formatCents(t.subtotal)}</dd>
                <dt className="self-center text-muted">Discount</dt>
                <dd className="text-right">
                  <input value={o.discount} onChange={(e) => update(o.key, { discount: e.target.value })} inputMode="decimal" placeholder="0.00" aria-label="Option discount in dollars" className={cn(inputClass, "ml-auto w-24 py-1 text-right")} />
                </dd>
                <dt className="text-muted">Tax ({(taxRateBps / 100).toFixed(2)}%)</dt>
                <dd className="text-right">{formatCents(t.tax)}</dd>
                <dt className="font-semibold">Total</dt>
                <dd className="text-right font-semibold">{formatCents(t.total)}</dd>
              </dl>
            </div>
          </fieldset>
        );
      })}
      <div className="flex items-center justify-between">
        {options.length < 6 ? (
          <Button variant="outline" size="sm" onClick={() => setOptions((os) => [...os, { key: nextKey(), name: `Option ${String.fromCharCode(65 + os.length)}`, description: "", discount: "", isRecommended: os.length === 0, items: [blankItem()] }])}>
            <Plus className="size-4" aria-hidden /> Add option
          </Button>
        ) : (
          <span className="text-xs text-muted">Up to 6 options.</span>
        )}
        <p className="text-xs text-muted">Tax and deposit are recalculated on save.</p>
      </div>
      {error ? (
        <p className="text-sm font-medium text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
