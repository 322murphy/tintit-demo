"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Plus, Search, Trash2, X } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Input, Select, Textarea, Label, inputClass } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { formatCents, dollarsToCents, applyBps, percentLabel } from "@/lib/money";
import { cn } from "@/lib/utils";
import { createInvoiceAction, customerJobsAction, searchCustomersAction } from "../actions";

type Customer = { id: string; name: string; detail: string; locationId: string | null };
type Line = { key: number; description: string; quantity: string; unitPrice: string; taxable: boolean };

const safeCents = (v: string) => {
  try {
    return dollarsToCents(v);
  } catch {
    return 0;
  }
};

function CustomerPicker({ value, onChange, error }: { value: Customer | null; onChange: (c: Customer | null) => void; error?: string }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Customer[]>([]);
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    timer.current = setTimeout(() => start(async () => setResults(await searchCustomersAction(q))), 250);
  }, [q]);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-border-strong bg-surface-2 px-3 py-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{value.name}</p>
          <p className="truncate text-xs text-muted">{value.detail}</p>
        </div>
        <button type="button" onClick={() => onChange(null)} className="rounded p-1 text-muted hover:bg-surface-3 hover:text-fg" aria-label="Change customer">
          <X className="size-4" />
        </button>
      </div>
    );
  }
  return (
    <div className="relative">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden />
        <input
          id="customerSearch"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          placeholder="Search name, email, phone or company…"
          className={cn(inputClass, "pl-9")}
          aria-invalid={error ? true : undefined}
          aria-autocomplete="list"
          aria-controls="customer-results"
          autoComplete="off"
        />
      </div>
      {open && q.trim().length >= 2 ? (
        <ul id="customer-results" role="listbox" className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-border bg-surface p-1 shadow-xl">
          {pending && !results.length ? <li className="px-3 py-2 text-sm text-muted">Searching…</li> : null}
          {!pending && !results.length ? <li className="px-3 py-2 text-sm text-muted">No customers found.</li> : null}
          {results.map((c) => (
            <li key={c.id} role="option" aria-selected={false}>
              <button
                type="button"
                className="w-full rounded-md px-3 py-2 text-left hover:bg-surface-2 focus:bg-surface-2"
                onClick={() => {
                  onChange(c);
                  setOpen(false);
                  setQ("");
                }}
              >
                <span className="block text-sm font-medium">{c.name}</span>
                <span className="block text-xs text-muted">{c.detail}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <p className="mt-1 text-xs font-medium text-danger">{error}</p> : null}
    </div>
  );
}

export function InvoiceForm({ locations, initialCustomer, initialJobId }: { locations: { id: string; name: string; taxRateBps: number }[]; initialCustomer: Customer | null; initialJobId: string | null }) {
  const [customer, setCustomer] = useState<Customer | null>(initialCustomer);
  const [jobs, setJobs] = useState<{ id: string; number: string; title: string; status: string; locationId: string }[]>([]);
  const [jobId, setJobId] = useState(initialJobId ?? "");
  const [locationId, setLocationId] = useState(initialCustomer?.locationId ?? locations[0]?.id ?? "");
  const [discount, setDiscount] = useState("");
  const [lines, setLines] = useState<Line[]>([{ key: 1, description: "", quantity: "1", unitPrice: "", taxable: true }]);
  const nextKey = useRef(2);

  useEffect(() => {
    if (!customer) {
      setJobs([]);
      setJobId("");
      return;
    }
    let cancelled = false;
    customerJobsAction(customer.id).then((j) => {
      if (!cancelled) setJobs(j);
    });
    if (customer.locationId && locations.some((l) => l.id === customer.locationId)) setLocationId(customer.locationId);
    return () => {
      cancelled = true;
    };
  }, [customer, locations]);

  const taxRate = locations.find((l) => l.id === locationId)?.taxRateBps ?? 0;
  const totals = useMemo(() => {
    const rows = lines.map((l) => ({ total: Math.round((Number(l.quantity) || 0) * safeCents(l.unitPrice)), taxable: l.taxable }));
    const subtotal = rows.reduce((s, r) => s + r.total, 0);
    const disc = Math.min(Math.max(0, safeCents(discount)), Math.max(0, subtotal));
    const taxableGross = rows.filter((r) => r.taxable).reduce((s, r) => s + r.total, 0);
    const taxableNet = subtotal > 0 ? taxableGross - Math.round((disc * taxableGross) / subtotal) : 0;
    const tax = applyBps(Math.max(0, taxableNet), taxRate);
    return { subtotal, disc, tax, total: subtotal - disc + tax };
  }, [lines, discount, taxRate]);

  const payload = JSON.stringify(lines.filter((l) => l.description.trim() || l.unitPrice.trim()).map((l) => ({ description: l.description, quantity: Number(l.quantity) || 0, unitPriceCents: safeCents(l.unitPrice), taxable: l.taxable })));
  const update = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  return (
    <ActionForm action={createInvoiceAction} redirectTo={(s) => (s.data?.id ? `/admin/invoices/${String(s.data.id)}` : undefined)}>
      {(state) => (
        <div className="space-y-6">
          <input type="hidden" name="customerId" value={customer?.id ?? ""} />
          <input type="hidden" name="linesJson" value={payload} />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label htmlFor="customerSearch" required>
                Customer
              </Label>
              <CustomerPicker value={customer} onChange={setCustomer} error={fieldError(state, "customerId")} />
            </div>
            <Select
              label="Related job (optional)"
              name="jobId"
              value={jobId}
              onChange={(e) => {
                setJobId(e.target.value);
                const j = jobs.find((x) => x.id === e.target.value);
                if (j && locations.some((l) => l.id === j.locationId)) setLocationId(j.locationId);
              }}
              placeholder={customer ? (jobs.length ? "No job" : "No jobs for this customer") : "Choose a customer first"}
              options={jobs.map((j) => ({ value: j.id, label: `${j.number} — ${j.title.slice(0, 50)} (${j.status.replace(/_/g, " ")})` }))}
              disabled={!customer}
              error={fieldError(state, "jobId")}
            />
            <Select label="Location" name="locationId" value={locationId} onChange={(e) => setLocationId(e.target.value)} options={locations.map((l) => ({ value: l.id, label: `${l.name} · tax ${percentLabel(l.taxRateBps)}` }))} hint="Sets the sales-tax rate" />
          </div>

          <fieldset>
            <legend className="mb-2 text-sm font-semibold">Line items</legend>
            {fieldError(state, "lines") ? <p className="mb-2 text-xs font-medium text-danger">{fieldError(state, "lines")}</p> : null}
            <div className="space-y-2">
              <div className="hidden grid-cols-[1fr_80px_120px_80px_110px_36px] gap-2 px-1 text-xs font-medium text-muted sm:grid">
                <span>Description</span>
                <span>Qty</span>
                <span>Unit price</span>
                <span>Taxable</span>
                <span className="text-right">Amount</span>
                <span />
              </div>
              {lines.map((l, idx) => (
                <div key={l.key} className="grid grid-cols-2 gap-2 rounded-lg border border-border p-2 sm:grid-cols-[1fr_80px_120px_80px_110px_36px] sm:items-center sm:border-0 sm:p-0">
                  <input aria-label={`Line ${idx + 1} description`} value={l.description} onChange={(e) => update(l.key, { description: e.target.value })} placeholder="e.g. Ceramic windshield strip" className={cn(inputClass, "col-span-2 sm:col-span-1")} />
                  <input aria-label={`Line ${idx + 1} quantity`} value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} inputMode="decimal" className={inputClass} />
                  <input aria-label={`Line ${idx + 1} unit price`} value={l.unitPrice} onChange={(e) => update(l.key, { unitPrice: e.target.value })} inputMode="decimal" placeholder="0.00" className={inputClass} />
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={l.taxable} onChange={(e) => update(l.key, { taxable: e.target.checked })} className="size-4 accent-[var(--brand)]" />
                    <span className="sm:sr-only">Taxable</span>
                  </label>
                  <span className="tabular text-right text-sm font-medium">{formatCents(Math.round((Number(l.quantity) || 0) * safeCents(l.unitPrice)))}</span>
                  <button type="button" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : ls))} disabled={lines.length === 1} className="justify-self-end rounded p-1.5 text-muted hover:bg-surface-2 hover:text-danger disabled:opacity-30" aria-label={`Remove line ${idx + 1}`}>
                    <Trash2 className="size-4" />
                  </button>
                </div>
              ))}
            </div>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => setLines((ls) => [...ls, { key: nextKey.current++, description: "", quantity: "1", unitPrice: "", taxable: true }])}>
              <Plus className="size-4" aria-hidden /> Add line
            </Button>
          </fieldset>

          <div className="grid gap-6 sm:grid-cols-2">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Discount" name="discount" inputMode="decimal" placeholder="0.00" value={discount} onChange={(e) => setDiscount(e.target.value)} error={fieldError(state, "discount")} />
              <Input label="Due in (days)" name="dueInDays" type="number" min={0} max={365} defaultValue={14} error={fieldError(state, "dueInDays")} />
              <Input label="PO number" name="poNumber" wrapperClassName="sm:col-span-2" />
              <Textarea label="Notes (shown on invoice)" name="notes" wrapperClassName="sm:col-span-2" rows={2} />
            </div>
            <dl className="h-fit space-y-1.5 rounded-xl bg-surface-2 p-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">Subtotal</dt>
                <dd className="tabular">{formatCents(totals.subtotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Discount</dt>
                <dd className="tabular">−{formatCents(totals.disc)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Tax ({percentLabel(taxRate)} on taxable lines)</dt>
                <dd className="tabular">{formatCents(totals.tax)}</dd>
              </div>
              <div className="flex justify-between border-t border-border pt-1.5 text-base font-semibold">
                <dt>Total</dt>
                <dd className="tabular">{formatCents(totals.total)}</dd>
              </div>
              <p className="pt-1 text-xs text-faint">Final amounts are recalculated on the server.</p>
            </dl>
          </div>

          <div className="flex flex-wrap gap-2">
            <SubmitButton name="mode" value="issue" pendingLabel="Saving…">
              Issue invoice
            </SubmitButton>
            <SubmitButton name="mode" value="draft" variant="outline" pendingLabel="Saving…">
              Save as draft
            </SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}
