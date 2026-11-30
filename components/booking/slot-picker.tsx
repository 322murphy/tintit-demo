"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export type DatesResult = { ok: true; timezone: string; dates: { dateKey: string; count: number }[] } | { ok: false; error: string };
export type SlotsResult = { ok: true; timezone: string; slots: { start: string; label: string }[] } | { ok: false; error: string };

export type PickedSlot = { start: string; label: string; dateKey: string; dateLabel: string };

function dayParts(dateKey: string) {
  const d = new Date(`${dateKey}T12:00:00Z`);
  return {
    weekday: new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(d),
    day: d.getUTCDate(),
    month: new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(d),
    long: new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }).format(d),
  };
}

/**
 * Date strip + time grid. Loaders are server actions bound by the parent, so
 * durations and resources are always decided server-side. Bump `refreshKey`
 * to reload after a booking conflict.
 */
export function SlotPicker({
  loadDates,
  loadSlots,
  value,
  onChange,
  refreshKey = 0,
  tone = "dark",
}: {
  loadDates: () => Promise<DatesResult>;
  loadSlots: (dateKey: string) => Promise<SlotsResult>;
  value: PickedSlot | null;
  onChange: (slot: PickedSlot | null) => void;
  refreshKey?: number;
  tone?: "dark" | "light";
}) {
  const [dates, setDates] = useState<{ dateKey: string; count: number }[] | null>(null);
  const [tz, setTz] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dateKey, setDateKey] = useState<string | null>(value?.dateKey ?? null);
  const [slots, setSlots] = useState<{ start: string; label: string }[] | null>(null);
  const [slotsBusy, setSlotsBusy] = useState(false);
  const strip = useRef<HTMLDivElement>(null);
  const loadDatesRef = useRef(loadDates);
  const loadSlotsRef = useRef(loadSlots);
  loadDatesRef.current = loadDates;
  loadSlotsRef.current = loadSlots;

  useEffect(() => {
    let live = true;
    setDates(null);
    setError(null);
    loadDatesRef.current().then((r) => {
      if (!live) return;
      if (!r.ok) return setError(r.error);
      setTz(r.timezone);
      setDates(r.dates);
      setDateKey((cur) => (cur && r.dates.some((d) => d.dateKey === cur && d.count > 0) ? cur : (r.dates.find((d) => d.count > 0)?.dateKey ?? null)));
    });
    return () => {
      live = false;
    };
  }, [refreshKey]);

  useEffect(() => {
    if (!dateKey) {
      setSlots(null);
      return;
    }
    let live = true;
    setSlotsBusy(true);
    loadSlotsRef.current(dateKey).then((r) => {
      if (!live) return;
      setSlotsBusy(false);
      if (!r.ok) {
        setError(r.error);
        setSlots([]);
        return;
      }
      setSlots(r.slots);
    });
    return () => {
      live = false;
    };
  }, [dateKey, refreshKey]);

  const light = tone === "light";
  const scroll = (dir: number) => strip.current?.scrollBy({ left: dir * 280, behavior: "smooth" });
  const openCount = dates?.filter((d) => d.count > 0).length ?? 0;

  return (
    <div>
      {error ? <p className={cn("mb-3 rounded-lg px-3 py-2 text-sm", light ? "bg-red-50 text-red-800" : "bg-danger-bg text-danger")}>{error}</p> : null}
      <div className="relative">
        <div ref={strip} className="scroll-thin -mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-2" role="listbox" aria-label="Choose a date">
          {!dates
            ? Array.from({ length: 7 }, (_, i) => <div key={i} className={cn("h-[88px] w-[72px] shrink-0 animate-pulse rounded-2xl", light ? "bg-black/5" : "bg-surface-2")} />)
            : dates.map((d) => {
                const p = dayParts(d.dateKey);
                const sel = d.dateKey === dateKey;
                const full = d.count === 0;
                return (
                  <button
                    key={d.dateKey}
                    type="button"
                    role="option"
                    aria-selected={sel}
                    disabled={full}
                    onClick={() => {
                      setDateKey(d.dateKey);
                      onChange(null);
                    }}
                    className={cn(
                      "flex h-[88px] w-[72px] shrink-0 snap-start flex-col items-center justify-center rounded-2xl border text-center transition-colors",
                      sel ? "border-brand bg-brand text-brand-ink" : light ? "border-black/12 bg-white hover:border-black/40" : "border-border bg-surface hover:border-border-strong",
                      full && "cursor-not-allowed opacity-40 hover:border-transparent",
                    )}
                  >
                    <span className="text-[11px] font-semibold uppercase tracking-wider opacity-80">{p.weekday}</span>
                    <span className="font-display text-2xl font-bold leading-tight">{p.day}</span>
                    <span className={cn("text-[10px] font-medium", sel ? "opacity-80" : "opacity-60")}>{full ? "Full" : `${d.count} open`}</span>
                  </button>
                );
              })}
        </div>
        {dates && dates.length > 5 ? (
          <div className="mt-1 hidden justify-end gap-1 sm:flex">
            <button type="button" onClick={() => scroll(-1)} className={cn("grid size-8 place-items-center rounded-full border", light ? "border-black/15" : "border-border")} aria-label="Earlier dates">
              <ChevronLeft className="size-4" aria-hidden />
            </button>
            <button type="button" onClick={() => scroll(1)} className={cn("grid size-8 place-items-center rounded-full border", light ? "border-black/15" : "border-border")} aria-label="Later dates">
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </div>
        ) : null}
      </div>
      {dates && openCount === 0 ? <p className={cn("mt-3 text-sm", light ? "text-black/60" : "text-muted")}>We&apos;re fully booked for the next two weeks online. Call us — we can often fit you in or add you to the waitlist.</p> : null}

      {dateKey ? (
        <div className="mt-5">
          <p className={cn("mb-2 text-sm font-semibold", light ? "text-black/70" : "text-fg")}>
            {dayParts(dateKey).long}
            {tz ? <span className={cn("ml-2 text-xs font-normal", light ? "text-black/45" : "text-muted")}>Times shown in studio time ({tz.replace(/_/g, " ")})</span> : null}
          </p>
          {slotsBusy || !slots ? (
            <div className={cn("flex items-center gap-2 py-4 text-sm", light ? "text-black/50" : "text-muted")}>
              <Loader2 className="size-4 animate-spin" aria-hidden /> Checking open times…
            </div>
          ) : slots.length === 0 ? (
            <p className={cn("py-3 text-sm", light ? "text-black/60" : "text-muted")}>No open times left on this day — try another date.</p>
          ) : (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6" role="listbox" aria-label="Choose a time">
              {slots.map((s) => {
                const sel = value?.start === s.start;
                return (
                  <button
                    key={s.start}
                    type="button"
                    role="option"
                    aria-selected={sel}
                    onClick={() => onChange({ start: s.start, label: s.label, dateKey, dateLabel: dayParts(dateKey).long })}
                    className={cn(
                      "h-12 rounded-xl border text-sm font-semibold tabular transition-colors",
                      sel ? "border-brand bg-brand text-brand-ink" : light ? "border-black/12 bg-white hover:border-black/40" : "border-border bg-surface hover:border-border-strong",
                    )}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
