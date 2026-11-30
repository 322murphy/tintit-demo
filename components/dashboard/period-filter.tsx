"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarRange } from "lucide-react";

const selectCls = "h-9 rounded-lg border border-border-strong bg-surface px-2 text-sm text-fg";

/**
 * GET filter bar shared by the dashboard and reports. Custom from/to inputs
 * appear when "Custom range" is chosen; everything is plain query params.
 */
export function PeriodFilter({
  path,
  presets,
  preset,
  from,
  to,
  locations,
  location,
  extra,
  hidden,
}: {
  path: string;
  presets: { value: string; label: string }[];
  preset: string;
  from: string;
  to: string;
  locations?: { value: string; label: string }[];
  location?: string;
  extra?: { name: string; label: string; value?: string; options: { value: string; label: string }[] }[];
  hidden?: Record<string, string>;
}) {
  const [p, setP] = useState(preset);
  return (
    <form action={path} method="get" className="mb-6 flex flex-wrap items-end gap-2 rounded-xl border border-border bg-surface p-3" aria-label="Filters">
      {Object.entries(hidden ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <label className="flex flex-col gap-1 text-xs font-medium text-muted">
        <span className="flex items-center gap-1">
          <CalendarRange className="size-3.5" aria-hidden /> Period
        </span>
        <select name="range" value={p} onChange={(e) => setP(e.target.value)} className={selectCls}>
          {presets.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      {p === "custom" ? (
        <>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted">
            From
            <input type="date" name="from" defaultValue={from} required className={selectCls} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted">
            To
            <input type="date" name="to" defaultValue={to} required className={selectCls} />
          </label>
        </>
      ) : null}
      {locations && locations.length > 1 ? (
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          Location
          <select name="location" defaultValue={location ?? ""} className={selectCls}>
            <option value="">All my locations</option>
            {locations.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {extra?.map((x) => (
        <label key={x.name} className="flex flex-col gap-1 text-xs font-medium text-muted">
          {x.label}
          <select name={x.name} defaultValue={x.value ?? ""} className={selectCls}>
            <option value="">All</option>
            {x.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      ))}
      <button type="submit" className="h-9 rounded-lg bg-brand px-4 text-sm font-semibold text-brand-ink hover:brightness-95">
        Apply
      </button>
      <Link href={path + (hidden && Object.keys(hidden).length ? `?${new URLSearchParams(hidden).toString()}` : "")} className="h-9 px-2 text-sm leading-9 text-muted hover:text-fg">
        Reset
      </Link>
    </form>
  );
}
