"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import { inputClass, Label } from "@/components/ui/field";
import { lookupCustomers } from "@/app/admin/customers/actions";
import { formatPhone, cn } from "@/lib/utils";
import type { CustomerOption } from "./types";

/**
 * Searchable customer combobox. Writes the chosen id into a hidden input so it
 * works inside any server-action form.
 */
export function CustomerPicker({
  name = "customerId",
  label = "Customer",
  defaultValue,
  onSelect,
  excludeId,
  required,
  error,
  hint,
  placeholder = "Search name, email, phone or company…",
}: {
  name?: string;
  label?: string;
  defaultValue?: CustomerOption | null;
  onSelect?: (c: CustomerOption | null) => void;
  excludeId?: string;
  required?: boolean;
  error?: string;
  hint?: string;
  placeholder?: string;
}) {
  const [selected, setSelected] = useState<CustomerOption | null>(defaultValue ?? null);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<CustomerOption[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const reqId = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const uid = useId();
  const inputId = `${uid}-input`;
  const listId = `${uid}-list`;

  useEffect(() => {
    if (selected) return;
    const term = q.trim();
    if (term.length < 2) {
      setResults([]);
      setOpen(false);
      return;
    }
    const mine = ++reqId.current;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await lookupCustomers(term, excludeId);
        if (mine !== reqId.current) return;
        setResults(r);
        setFailed(null);
        setActive(0);
        setOpen(true);
      } catch {
        if (mine === reqId.current) setFailed("Search failed. Try again.");
      } finally {
        if (mine === reqId.current) setLoading(false);
      }
    }, 220);
    return () => clearTimeout(t);
  }, [q, selected, excludeId]);

  const choose = (c: CustomerOption | null) => {
    setSelected(c);
    setOpen(false);
    setQ("");
    onSelect?.(c);
    if (!c) setTimeout(() => inputRef.current?.focus(), 0);
  };

  return (
    <div className="relative">
      {label ? (
        <Label htmlFor={inputId} required={required}>
          {label}
        </Label>
      ) : null}
      <input type="hidden" name={name} value={selected?.id ?? ""} />
      {selected ? (
        <div className={cn(inputClass, "flex items-center justify-between gap-2 py-1.5")}>
          <span className="min-w-0">
            <span className="block truncate font-medium">{selected.name}</span>
            <span className="block truncate text-xs text-muted">{[selected.email, formatPhone(selected.phone)].filter(Boolean).join(" · ") || "No contact details"}</span>
          </span>
          <button type="button" onClick={() => choose(null)} className="rounded-md p-1 text-muted hover:bg-surface-2 hover:text-fg" aria-label={`Clear ${label.toLowerCase()}`}>
            <X className="size-4" />
          </button>
        </div>
      ) : (
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden />
          <input
            ref={inputRef}
            id={inputId}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-invalid={error ? true : undefined}
            aria-activedescendant={open && results[active] ? `${listId}-${active}` : undefined}
            autoComplete="off"
            value={q}
            placeholder={placeholder}
            onChange={(e) => setQ(e.target.value)}
            onFocus={() => results.length && setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setOpen(true);
                setActive((a) => Math.min(results.length - 1, a + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(0, a - 1));
              } else if (e.key === "Enter") {
                if (open && results[active]) {
                  e.preventDefault();
                  choose(results[active]);
                }
              } else if (e.key === "Escape") {
                setOpen(false);
              }
            }}
            className={cn(inputClass, "pl-9 pr-9")}
          />
          {loading ? <Loader2 className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-faint" aria-hidden /> : null}
        </div>
      )}
      {open && !selected ? (
        <ul id={listId} role="listbox" className="absolute z-40 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-border bg-surface py-1 shadow-xl scroll-thin">
          {results.length === 0 ? <li className="px-3 py-2 text-sm text-muted">No customers match “{q.trim()}”.</li> : null}
          {results.map((c, i) => (
            <li
              key={c.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(c);
              }}
              onMouseEnter={() => setActive(i)}
              className={cn("cursor-pointer px-3 py-2 text-sm", i === active ? "bg-surface-2" : "")}
            >
              <span className="block font-medium text-fg">{c.name}</span>
              <span className="block text-xs text-muted">{[c.email, formatPhone(c.phone)].filter(Boolean).join(" · ") || "No contact details"}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {failed ? <p className="mt-1 text-xs text-danger">{failed}</p> : null}
      {hint && !error ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
      {error ? (
        <p className="mt-1 text-xs font-medium text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
