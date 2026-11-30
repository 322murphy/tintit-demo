"use client";

import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, FileUp, Loader2 } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Input, Select, Textarea } from "@/components/ui/field";
import { buttonClass } from "@/components/ui/button";
import { COVERAGE, type CoverageKey } from "@/lib/catalog/coverage";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { ActionState } from "@/lib/action";
import type { FleetRequestResult } from "@/lib/services/partner";
import { addPartnerVehicle, importPartnerVehicles, submitPartnerRequest } from "@/app/partner/actions";

type ClassOpt = { id: string; name: string };

export function PartnerVehicleForm({ classes }: { classes: ClassOpt[] }) {
  return (
    <ActionForm action={addPartnerVehicle} resetOnSuccess successMessage="Vehicle added.">
      {(state) => (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Input label="Unit / stock #" name="unitNumber" error={fieldError(state, "unitNumber")} />
            <Input label="Year" name="year" inputMode="numeric" maxLength={4} error={fieldError(state, "year")} />
            <Input label="Make" name="make" required error={fieldError(state, "make")} />
            <Input label="Model" name="model" required error={fieldError(state, "model")} />
            <Input label="VIN" name="vin" maxLength={17} className="font-mono uppercase" error={fieldError(state, "vin")} />
            <Input label="Color" name="color" />
            <Select label="Vehicle type" name="vehicleClassId" placeholder="Detect automatically" options={classes.map((c) => ({ value: c.id, label: c.name }))} />
          </div>
          <SubmitButton pendingLabel="Adding…">Add vehicle</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function CsvImportForm() {
  const [state, action, pending] = useActionState(importPartnerVehicles, { ok: false } as ActionState);
  const errors = (state.data?.errors as { row: number; message: string }[] | undefined) ?? [];
  return (
    <form action={action} className="space-y-4" encType="multipart/form-data">
      <p className="text-sm text-muted">
        Columns: <code className="rounded bg-surface-3 px-1.5 py-0.5 text-xs">year,make,model,vin,unit_number,color</code>. Make and model are required; up to 500 rows.
      </p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="flex flex-1 cursor-pointer items-center gap-3 rounded-xl border border-dashed border-border-strong p-4 text-sm hover:bg-surface-2">
          <FileUp className="size-5 text-muted" aria-hidden />
          <input type="file" name="file" accept=".csv,text/csv" className="text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-surface-3 file:px-3 file:py-1.5 file:font-semibold" />
        </label>
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer font-medium text-muted">…or paste CSV text</summary>
        <textarea name="csv" rows={5} className="mt-2 block w-full rounded-lg border border-border-strong bg-surface p-3 font-mono text-xs" placeholder={"year,make,model,vin,unit_number,color\n2024,Toyota,Camry,4T1B11HK5RU000001,STK-3001,Silver"} />
      </details>
      <button type="submit" disabled={pending} className={buttonClass("primary", "md")}>
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} Import vehicles
      </button>
      {state.at ? (
        <div className="space-y-2">
          {state.message ? (
            <p role="status" className={cn("flex items-center gap-2 rounded-lg px-3 py-2 text-sm", state.ok ? "bg-success-bg text-success" : "bg-warning-bg text-warning")}>
              <CheckCircle2 className="size-4" aria-hidden /> {state.message}
            </p>
          ) : state.error ? (
            <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">
              {state.error}
            </p>
          ) : null}
          {errors.length ? (
            <div className="overflow-hidden rounded-xl border border-border">
              <p className="flex items-center gap-2 bg-warning-bg px-3 py-2 text-sm font-semibold text-warning">
                <AlertTriangle className="size-4" aria-hidden /> {errors.length} row{errors.length === 1 ? "" : "s"} skipped
              </p>
              <table className="w-full text-sm">
                <thead className="bg-surface-2 text-left text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th scope="col" className="w-20 px-3 py-2">Row</th>
                    <th scope="col" className="px-3 py-2">Problem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {errors.map((e) => (
                    <tr key={e.row}>
                      <td className="tabular px-3 py-2">{e.row}</td>
                      <td className="px-3 py-2">{e.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}

type VehicleOpt = { id: string; label: string; unit: string | null; vehicleClassId: string | null };
type FilmOpt = { id: string; name: string; technologyLabel: string; vltOptions: number[] };
type PackageOpt = { id: string; name: string; coverageKeys: CoverageKey[] };

export function FleetRequestForm({ vehicles, classes, films, packages, poRequired }: { vehicles: VehicleOpt[]; classes: ClassOpt[]; films: FilmOpt[]; packages: PackageOpt[]; poRequired: boolean }) {
  const [state, action, pending] = useActionState(submitPartnerRequest, { ok: false } as ActionState);
  const [selected, setSelected] = useState<string[]>([]);
  const [coverage, setCoverage] = useState<CoverageKey[]>(packages[0]?.coverageKeys ?? ["front_two"]);
  const [filmId, setFilmId] = useState(films[0]?.id ?? "");
  const [filter, setFilter] = useState("");
  const film = films.find((f) => f.id === filmId);
  const shown = useMemo(() => vehicles.filter((v) => !filter || `${v.unit ?? ""} ${v.label}`.toLowerCase().includes(filter.toLowerCase())), [vehicles, filter]);
  const results = state.ok ? (state.data?.results as FleetRequestResult[] | undefined) : undefined;

  if (results) {
    return (
      <div className="space-y-4">
        <p role="status" className="rounded-xl bg-success-bg px-4 py-3 text-sm font-semibold text-success">
          {state.message} The shop has been notified to schedule.
        </p>
        <ul className="divide-y divide-border rounded-2xl border border-border bg-surface">
          {results.map((r) => (
            <li key={r.vehicleId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <span className="font-medium">{vehicles.find((v) => v.id === r.vehicleId)?.label ?? r.label}</span>
              <span className="flex items-center gap-3">
                {r.totalCents !== undefined ? <span className="tabular">{formatCents(r.totalCents)}</span> : null}
                <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", r.status === "submitted" ? "bg-success-bg text-success" : r.status === "review" ? "bg-warning-bg text-warning" : "bg-danger-bg text-danger")}>
                  {r.status === "submitted" ? `Submitted · ${r.jobNumber}` : r.status === "review" ? "Shop will review pricing" : (r.message ?? "Failed")}
                </span>
              </span>
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <Link href="/partner/jobs" className={buttonClass("primary", "md")}>
            Track jobs
          </Link>
          <button type="button" onClick={() => window.location.reload()} className={buttonClass("outline", "md")}>
            New request
          </button>
        </div>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-8" noValidate>
      <section>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <h2 className="text-sm font-bold uppercase tracking-[0.14em]">1. Vehicles</h2>
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by unit, make, model…" aria-label="Filter vehicles" className="h-9 w-full rounded-lg border border-border-strong bg-surface px-3 text-sm sm:w-64" />
        </div>
        {vehicles.length ? (
          <div className="max-h-80 overflow-y-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-surface-2 text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="w-10 px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label="Select all shown"
                      checked={shown.length > 0 && shown.every((v) => selected.includes(v.id))}
                      onChange={(e) => setSelected(e.target.checked ? Array.from(new Set([...selected, ...shown.map((v) => v.id)])) : selected.filter((id) => !shown.some((v) => v.id === id)))}
                      className="size-4 accent-[#121214]"
                    />
                  </th>
                  <th scope="col" className="px-3 py-2">Vehicle</th>
                  <th scope="col" className="px-3 py-2">Type</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {shown.map((v) => {
                  const on = selected.includes(v.id);
                  return (
                    <tr key={v.id} className={cn(on && "bg-[#f5c400]/10")}>
                      <td className="px-3 py-2">
                        <input type="checkbox" name="vehicleIds[]" value={v.id} checked={on} onChange={(e) => setSelected(e.target.checked ? [...selected, v.id] : selected.filter((x) => x !== v.id))} aria-label={`Select ${v.label}`} className="size-4 accent-[#121214]" />
                      </td>
                      <td className="px-3 py-2">
                        <span className="font-medium">{v.unit ? `${v.unit} · ` : ""}</span>
                        {v.label}
                      </td>
                      <td className="px-3 py-1.5">
                        <select name={`class_${v.id}`} defaultValue={v.vehicleClassId ?? ""} aria-label={`Vehicle type for ${v.label}`} className={cn("h-8 rounded-lg border bg-surface px-2 text-xs", !v.vehicleClassId && on ? "border-danger" : "border-border-strong")}>
                          <option value="">Choose…</option>
                          {classes.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="rounded-xl border border-dashed border-border-strong p-4 text-sm text-muted">
            No vehicles on your account yet. <Link href="/partner/vehicles" className="font-semibold text-fg underline">Add or import vehicles</Link> first.
          </p>
        )}
        <p className="mt-2 text-xs text-muted">{selected.length} selected</p>
        {fieldError(state, "vehicleIds") ? <p className="text-xs font-medium text-danger">{fieldError(state, "vehicleIds")}</p> : null}
      </section>

      <section>
        <h2 className="mb-3 text-sm font-bold uppercase tracking-[0.14em]">2. Coverage</h2>
        <div className="mb-3 flex flex-wrap gap-2">
          {packages.map((p) => {
            const on = p.coverageKeys.length === coverage.length && p.coverageKeys.every((k) => coverage.includes(k));
            return (
              <button key={p.id} type="button" onClick={() => setCoverage([...p.coverageKeys])} aria-pressed={on} className={cn("h-10 rounded-full border px-4 text-sm font-semibold", on ? "border-[#121214] bg-[#121214] text-white" : "border-border-strong bg-surface")}>
                {p.name}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {COVERAGE.map((c) => (
            <label key={c.key} className="flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-sm">
              <input type="checkbox" name="coverage[]" value={c.key} checked={coverage.includes(c.key)} onChange={(e) => setCoverage(e.target.checked ? [...coverage, c.key] : coverage.filter((k) => k !== c.key))} className="size-4 accent-[#121214]" />
              {c.short}
            </label>
          ))}
        </div>
        {fieldError(state, "coverage") ? <p className="mt-1 text-xs font-medium text-danger">{fieldError(state, "coverage")}</p> : null}
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <h2 className="text-sm font-bold uppercase tracking-[0.14em] sm:col-span-2">3. Film & details</h2>
        <Select label="Film" name="filmId" value={filmId} onChange={(e) => setFilmId(e.target.value)} options={films.map((f) => ({ value: f.id, label: `${f.name} (${f.technologyLabel})` }))} error={fieldError(state, "filmId")} />
        <Select label="Shade (VLT)" name="vlt" placeholder="Shop to confirm" options={(film?.vltOptions ?? []).map((v) => ({ value: String(v), label: `${v}%` }))} error={fieldError(state, "vlt")} />
        <Input label={poRequired ? "PO number" : "PO number (optional)"} name="poNumber" required={poRequired} error={fieldError(state, "poNumber")} />
        <Input label="Preferred dates" name="preferredDates" placeholder="e.g. week of Dec 14, mornings" />
        <Textarea wrapperClassName="sm:col-span-2" label="Notes for the shop" name="notes" rows={2} />
      </section>

      {state.error && !state.ok ? (
        <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      ) : null}
      <div className="flex items-center justify-between gap-3 border-t border-border pt-5">
        <p className="text-xs text-muted">Billed to your account on terms at your account pricing. You approve as {selected.length ? `${selected.length} job${selected.length === 1 ? "" : "s"}` : "jobs"} on submit.</p>
        <button type="submit" disabled={pending || !selected.length} className={buttonClass("primary", "lg")}>
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} Submit {selected.length || ""} request{selected.length === 1 ? "" : "s"}
        </button>
      </div>
    </form>
  );
}
