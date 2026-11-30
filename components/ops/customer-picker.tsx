"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { Loader2, Search, X } from "lucide-react";
import { inputClass } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { searchCustomersAction, type CustomerOption } from "./actions";

/** Searchable customer combobox. Submits the selected id in a hidden input. */
export function CustomerPicker({
  name = "customerId",
  label = "Customer",
  initial,
  onChange,
  error,
  required,
}: {
  name?: string;
  label?: string;
  initial?: { id: string; label: string } | null;
  onChange?: (c: { id: string; label: string } | null) => void;
  error?: string;
  required?: boolean;
}) {
  const id = useId();
  const [selected, setSelected] = useState<{ id: string; label: string } | null>(initial ?? null);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<CustomerOption[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pending, start] = useTransition();
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    window.clearTimeout(timer.current);
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    timer.current = window.setTimeout(() => {
      start(async () => {
        const r = await searchCustomersAction(q);
        setResults(r);
        setActive(0);
        setOpen(true);
      });
    }, 250);
    return () => window.clearTimeout(timer.current);
  }, [q]);

  const choose = (c: { id: string; label: string } | null) => {
    setSelected(c);
    setOpen(false);
    setQ("");
    onChange?.(c);
  };

  return (
    <div className="relative">
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-fg">
        {label}
        {required ? <span className="ml-0.5 text-danger" aria-hidden="true">*</span> : null}
      </label>
      <input type="hidden" name={name} value={selected?.id ?? ""} />
      {selected ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-border-strong bg-surface-2 px-3 py-2 text-sm">
          <span className="truncate font-medium">{selected.label}</span>
          <button type="button" onClick={() => choose(null)} className="rounded p-0.5 text-muted hover:text-fg" aria-label="Change customer">
            <X className="size-4" />
          </button>
        </div>
      ) : (
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden />
          <input
            id={id}
            role="combobox"
            aria-expanded={open}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-invalid={error ? true : undefined}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onFocus={() => results.length && setOpen(true)}
            onBlur={() => window.setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, results.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === "Enter" && open && results[active]) {
                e.preventDefault();
                choose({ id: results[active].id, label: results[active].label });
              } else if (e.key === "Escape") setOpen(false);
            }}
            placeholder="Search name, phone or email…"
            autoComplete="off"
            className={cn(inputClass, "pl-8")}
          />
          {pending ? <Loader2 className="absolute right-2.5 top-1/2 size-4 -translate-y-1/2 animate-spin text-faint" aria-hidden /> : null}
          {open ? (
            <ul id={`${id}-list`} role="listbox" className="absolute z-40 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border border-border bg-surface p-1 shadow-xl">
              {results.length === 0 ? <li className="px-3 py-2 text-sm text-muted">No customers match “{q}”.</li> : null}
              {results.map((r, i) => (
                <li key={r.id} role="option" aria-selected={i === active}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose({ id: r.id, label: r.label })}
                    className={cn("w-full rounded-lg px-3 py-2 text-left text-sm", i === active ? "bg-surface-2" : "hover:bg-surface-2")}
                  >
                    <span className="block font-medium text-fg">{r.label}</span>
                    {r.detail ? <span className="block text-xs text-muted">{r.detail}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
      {error ? (
        <p className="mt-1 text-xs font-medium text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
