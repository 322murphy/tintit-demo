"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Input, Select, Textarea, inputClass } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { createPoAction } from "../actions";

type Item = { id: string; name: string; sku: string; unit: string; kind: string; supplierId: string | null; unitCostCents: number; reorderQty: number; rollWidthIn: number | null; rollLengthFt: number | null };
type Line = { key: number; itemId: string; description: string; quantity: string; rolls: string; unitCost: string; rollWidthIn: string; rollLengthFt: string };

function toCents(v: string) {
  const n = Number(v.replace(/[$,]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

export function PoForm({ suppliers, locations, items, initial }: { suppliers: { value: string; label: string; leadTimeDays: number; minOrderCents: number }[]; locations: { value: string; label: string }[]; items: Item[]; initial: { supplierId: string; locationId: string; itemId: string | null } }) {
  const [supplierId, setSupplierId] = useState(initial.supplierId);
  const lineFor = (item: Item | undefined, key: number): Line => {
    const film = item?.kind === "film" && item.rollLengthFt;
    const rolls = film ? Math.max(1, Math.ceil((item.reorderQty || item.rollLengthFt!) / item.rollLengthFt!)) : 0;
    return {
      key,
      itemId: item?.id ?? "",
      description: item ? (film ? `${item.name} × ${item.rollLengthFt} ft` : item.name) : "",
      quantity: item && !film ? String(item.reorderQty || 1) : "",
      rolls: film ? String(rolls) : "",
      unitCost: item ? (item.unitCostCents / 100).toFixed(2) : "",
      rollWidthIn: item?.rollWidthIn ? String(item.rollWidthIn) : "",
      rollLengthFt: item?.rollLengthFt ? String(item.rollLengthFt) : "",
    };
  };
  const [lines, setLines] = useState<Line[]>(() => [lineFor(items.find((i) => i.id === initial.itemId), 0)]);
  const supplier = suppliers.find((s) => s.value === supplierId);
  const sorted = [...items].sort((a, b) => Number(b.supplierId === supplierId) - Number(a.supplierId === supplierId) || a.name.localeCompare(b.name));

  const itemOf = (l: Line) => items.find((i) => i.id === l.itemId);
  const isRollLine = (l: Line) => itemOf(l)?.kind === "film" && Number(l.rollLengthFt) > 0;
  const qtyOf = (l: Line) => (isRollLine(l) ? (Number(l.rolls) || 0) * Number(l.rollLengthFt) : Number(l.quantity) || 0);
  const subtotal = lines.reduce((s, l) => s + Math.round(qtyOf(l) * toCents(l.unitCost)), 0);
  const update = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const payload = JSON.stringify(
    lines
      .filter((l) => l.itemId)
      .map((l) => ({ itemId: l.itemId, description: l.description, quantity: qtyOf(l), unitCostCents: toCents(l.unitCost), rollWidthIn: isRollLine(l) ? Number(l.rollWidthIn) || null : null, rollLengthFt: isRollLine(l) ? Number(l.rollLengthFt) || null : null })),
  );

  return (
    <ActionForm action={createPoAction} redirectTo={(s) => (s.data?.id ? `/admin/purchase-orders/${String(s.data.id)}` : undefined)}>
      {(state) => (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <Select label="Supplier" name="supplierId" value={supplierId} onChange={(e) => setSupplierId(e.target.value)} options={suppliers} error={fieldError(state, "supplierId")} hint={supplier ? `Lead time ${supplier.leadTimeDays} days${supplier.minOrderCents ? ` · minimum ${formatCents(supplier.minOrderCents)}` : ""}` : undefined} />
            <Select label="Ship to" name="locationId" defaultValue={initial.locationId} options={locations} error={fieldError(state, "locationId")} />
            <Input label="Expected delivery" name="expectedOn" type="date" error={fieldError(state, "expectedOn")} />
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold">Line items</h3>
              <span className="text-xs text-muted">Items from {supplier?.label ?? "this supplier"} are listed first</span>
            </div>
            <div className="space-y-3">
              {lines.map((l, idx) => {
                const item = itemOf(l);
                const roll = isRollLine(l);
                return (
                  <div key={l.key} className="rounded-xl border border-border p-3">
                    <div className="grid gap-3 md:grid-cols-12">
                      <div className="md:col-span-4">
                        <label className="mb-1 block text-xs font-medium text-muted" htmlFor={`item-${l.key}`}>
                          Item
                        </label>
                        <select
                          id={`item-${l.key}`}
                          value={l.itemId}
                          onChange={(e) => {
                            update(l.key, lineFor(items.find((i) => i.id === e.target.value), l.key));
                          }}
                          className={inputClass}
                        >
                          <option value="">Choose an item…</option>
                          {sorted.map((i) => (
                            <option key={i.id} value={i.id}>
                              {i.name} ({i.sku})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="md:col-span-4">
                        <label className="mb-1 block text-xs font-medium text-muted" htmlFor={`desc-${l.key}`}>
                          Description
                        </label>
                        <input id={`desc-${l.key}`} value={l.description} onChange={(e) => update(l.key, { description: e.target.value })} className={inputClass} />
                      </div>
                      {roll ? (
                        <>
                          <div className="md:col-span-1">
                            <label className="mb-1 block text-xs font-medium text-muted" htmlFor={`rolls-${l.key}`}>
                              Rolls
                            </label>
                            <input id={`rolls-${l.key}`} type="number" min="1" step="1" value={l.rolls} onChange={(e) => update(l.key, { rolls: e.target.value })} className={inputClass} />
                          </div>
                          <div className="md:col-span-1">
                            <label className="mb-1 block text-xs font-medium text-muted" htmlFor={`len-${l.key}`}>
                              ft/roll
                            </label>
                            <input id={`len-${l.key}`} type="number" min="1" value={l.rollLengthFt} onChange={(e) => update(l.key, { rollLengthFt: e.target.value })} className={inputClass} />
                          </div>
                        </>
                      ) : (
                        <div className="md:col-span-2">
                          <label className="mb-1 block text-xs font-medium text-muted" htmlFor={`qty-${l.key}`}>
                            Qty {item ? `(${item.unit})` : ""}
                          </label>
                          <input id={`qty-${l.key}`} type="number" min="0" step="any" value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} className={inputClass} />
                        </div>
                      )}
                      <div className="md:col-span-2">
                        <label className="mb-1 block text-xs font-medium text-muted" htmlFor={`cost-${l.key}`}>
                          Unit cost{item ? ` /${item.unit}` : ""}
                        </label>
                        <input id={`cost-${l.key}`} inputMode="decimal" value={l.unitCost} onChange={(e) => update(l.key, { unitCost: e.target.value })} className={inputClass} />
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                      <span className="flex items-center gap-2">
                        {roll ? (
                          <>
                            <label htmlFor={`w-${l.key}`}>Roll width</label>
                            <input id={`w-${l.key}`} type="number" min="1" value={l.rollWidthIn} onChange={(e) => update(l.key, { rollWidthIn: e.target.value })} className="h-7 w-16 rounded border border-border-strong bg-surface px-1.5 text-xs" />
                            in · {qtyOf(l)} ft total · each roll becomes a tracked roll on receipt
                          </>
                        ) : (
                          <span>{item ? `${item.kind}` : "Pick an item"}</span>
                        )}
                      </span>
                      <span className="flex items-center gap-3">
                        <span className="tabular font-semibold text-fg">{formatCents(Math.round(qtyOf(l) * toCents(l.unitCost)))}</span>
                        {lines.length > 1 ? (
                          <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="rounded p-1 hover:text-danger" aria-label={`Remove line ${idx + 1}`}>
                            <Trash2 className="size-4" />
                          </button>
                        ) : null}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <Button variant="outline" size="sm" onClick={() => setLines((ls) => [...ls, lineFor(undefined, Date.now())])}>
                <Plus className="size-4" aria-hidden /> Add line
              </Button>
              <p className={cn("tabular text-base font-semibold", supplier?.minOrderCents && subtotal < supplier.minOrderCents ? "text-warning" : "text-fg")}>
                Subtotal {formatCents(subtotal)}
                {supplier?.minOrderCents && subtotal < supplier.minOrderCents ? <span className="block text-xs font-normal">Below the supplier minimum of {formatCents(supplier.minOrderCents)}</span> : null}
              </p>
            </div>
            {fieldError(state, "lines") ? <p className="mt-2 text-sm text-danger">{fieldError(state, "lines")}</p> : null}
          </div>
          <input type="hidden" name="lines" value={payload} />
          <Textarea label="Notes to supplier" name="notes" rows={2} placeholder="Delivery instructions, account number…" />
          <div className="flex flex-wrap gap-2">
            <SubmitButton name="submit" value="true" pendingLabel="Saving…">
              Save & submit for approval
            </SubmitButton>
            <SubmitButton name="submit" value="false" variant="outline">
              Save as draft
            </SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}
