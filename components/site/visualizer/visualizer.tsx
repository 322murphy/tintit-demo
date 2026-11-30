"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Columns2, Info } from "lucide-react";
import { COVERAGE, COVERAGE_KEYS, FILM_TECHNOLOGY_LABELS, VLT_COMMON, type CoverageKey } from "@/lib/catalog/coverage";
import { cn } from "@/lib/utils";
import { track } from "../track";
import { BODIES, BODY_ORDER, coverageForBody, tintColor, tintOpacity, type BodyKey, type ViewKey } from "./bodies";
import { CarArt } from "./car-art";

export type VisualizerFilm = { id: string; name: string; technology: string; tier: string | null; vltOptions: number[] };

const PAINTS = [
  { name: "Obsidian black", hex: "#141518" },
  { name: "Glacier white", hex: "#e6e7e9" },
  { name: "Lunar silver", hex: "#b4b8be" },
  { name: "Graphite", hex: "#4a4e55" },
  { name: "Deep blue", hex: "#1c2a48" },
  { name: "Racing red", hex: "#8e161a" },
];

const VIEWS: { key: ViewKey; label: string }[] = [
  { key: "side", label: "Side" },
  { key: "front", label: "Front" },
  { key: "rear", label: "Rear" },
];

const TIER_LABEL: Record<string, string> = { good: "Good", better: "Better", best: "Best" };

const segment =
  "flex min-h-11 cursor-pointer items-center justify-center rounded-sm border px-3 text-sm font-medium transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring";

export function Visualizer({ films, classKeys }: { films: VisualizerFilm[]; classKeys: string[] }) {
  const router = useRouter();
  const defaultFilm = films.find((f) => f.tier === "better") ?? films[0] ?? null;
  const [body, setBody] = useState<BodyKey>("sedan");
  const [view, setView] = useState<ViewKey>("side");
  const [paint, setPaint] = useState(PAINTS[1].hex);
  const [filmId, setFilmId] = useState<string | null>(defaultFilm?.id ?? null);
  const [vlt, setVlt] = useState(20);
  const [selected, setSelected] = useState<CoverageKey[]>(["front_two", "rear_sides", "rear_windshield"]);
  const [hover, setHover] = useState<CoverageKey | null>(null);
  const [compare, setCompare] = useState(false);
  const [split, setSplit] = useState(50);

  const film = films.find((f) => f.id === filmId) ?? null;
  const shades = film?.vltOptions.length ? [...film.vltOptions].sort((a, b) => a - b) : VLT_COMMON;
  const available = useMemo(() => coverageForBody(body), [body]);
  const active = COVERAGE_KEYS.filter((k) => selected.includes(k) && available.includes(k));

  const toggle = (k: CoverageKey) => setSelected((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]));

  const chooseFilm = (id: string) => {
    setFilmId(id);
    const f = films.find((x) => x.id === id);
    if (f?.vltOptions.length && !f.vltOptions.includes(vlt)) {
      setVlt(f.vltOptions.reduce((best, v) => (Math.abs(v - vlt) < Math.abs(best - vlt) ? v : best), f.vltOptions[0]));
    }
  };

  const classKey = classKeys.includes(BODIES[body].classKey) ? BODIES[body].classKey : null;
  const addToQuote = () => {
    const sp = new URLSearchParams();
    if (classKey) sp.set("class", classKey);
    sp.set("coverage", active.join(","));
    sp.set("vlt", String(vlt));
    if (film) sp.set("film", film.id);
    track("visualizer_to_quote", { body, vlt, windows: active.length });
    router.push(`/quote?${sp.toString().replace(/%2C/g, ",")}`);
  };

  const art = (showTint: boolean, prefix: string, interactive: boolean) => (
    <CarArt
      body={body}
      view={view}
      paint={paint}
      vlt={vlt}
      technology={film?.technology}
      coverage={active}
      showTint={showTint}
      idPrefix={prefix}
      hover={interactive ? hover : null}
      onToggle={interactive ? toggle : undefined}
      onHover={interactive ? setHover : undefined}
      className="h-auto w-full select-none"
    />
  );

  return (
    <div className="grid overflow-clip rounded-sm border border-border bg-[#0b0b0d] lg:grid-cols-12">
      {/* Stage */}
      <div className="flex flex-col bg-[#0b0b0d] lg:sticky lg:top-20 lg:col-span-8 lg:self-start">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-6">
          <fieldset className="flex flex-wrap gap-1.5">
            <legend className="sr-only">Body style</legend>
            {BODY_ORDER.map((k) => (
              <label key={k} className="relative">
                <input type="radio" name="viz-body" value={k} checked={body === k} onChange={() => setBody(k)} className="peer sr-only" />
                <span className={cn(segment, "font-display text-[15px] uppercase tracking-[0.08em]", body === k ? "border-brand bg-brand/10 text-fg" : "border-white/10 text-fg/65 hover:border-white/30 hover:text-fg")}>{BODIES[k].label}</span>
              </label>
            ))}
          </fieldset>
          <fieldset className="flex gap-1.5">
            <legend className="sr-only">View</legend>
            {VIEWS.map((v) => (
              <label key={v.key} className="relative">
                <input type="radio" name="viz-view" value={v.key} checked={view === v.key} onChange={() => setView(v.key)} className="peer sr-only" />
                <span className={cn(segment, "px-3.5 text-xs uppercase tracking-[0.16em]", view === v.key ? "border-white/40 bg-white/10 text-fg" : "border-white/10 text-fg/60 hover:text-fg")}>{v.label}</span>
              </label>
            ))}
          </fieldset>
        </div>

        <div className="relative flex min-h-[260px] items-center justify-center overflow-hidden px-2 py-8 sm:min-h-[420px] sm:px-8 sm:py-12 xl:min-h-[480px]">
          <div aria-hidden className="absolute inset-0 bg-[radial-gradient(ellipse_70%_55%_at_50%_42%,#26282e_0%,#121316_45%,#0b0b0d_75%)]" />
          <div aria-hidden className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/60 to-transparent" />
          <div aria-hidden className="absolute inset-x-[8%] bottom-[18%] h-px bg-gradient-to-r from-transparent via-white/10 to-transparent" />
          <div className={cn("relative w-full", view === "side" ? "max-w-[880px]" : "max-w-[520px]")}>
            {compare ? (
              <div className="relative">
                {art(false, "viz-before", false)}
                <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${split}%)` }}>
                  {art(true, "viz-after", false)}
                </div>
                <div aria-hidden className="pointer-events-none absolute inset-y-0 w-px bg-brand" style={{ left: `${split}%` }}>
                  <span className="absolute left-1/2 top-1/2 flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-brand bg-bg text-brand shadow-lg">
                    <Columns2 className="size-4" strokeWidth={1.75} />
                  </span>
                </div>
                <span className="pointer-events-none absolute left-2 top-0 text-[10px] font-semibold uppercase tracking-[0.24em] text-muted">Before</span>
                <span className="pointer-events-none absolute right-2 top-0 text-[10px] font-semibold uppercase tracking-[0.24em] text-brand">After</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={split}
                  onChange={(e) => setSplit(Number(e.target.value))}
                  aria-label="Before and after comparison position"
                  className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
                />
              </div>
            ) : (
              art(true, "viz-main", true)
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 sm:px-6">
          <dl className="flex flex-wrap gap-x-6 gap-y-1 text-[11px] uppercase tracking-[0.18em]">
            <div className="flex gap-2">
              <dt className="text-faint">Film</dt>
              <dd className="text-fg">{film?.name ?? "—"}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-faint">Shade</dt>
              <dd className="tabular text-brand">{vlt}% VLT</dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-faint">Glass</dt>
              <dd className="text-fg">{active.length ? `${active.length} area${active.length === 1 ? "" : "s"}` : "none"}</dd>
            </div>
          </dl>
          <button
            type="button"
            aria-pressed={compare}
            onClick={() => setCompare((v) => !v)}
            className={cn("inline-flex min-h-11 items-center gap-2 rounded-sm border px-3 text-xs font-semibold uppercase tracking-[0.16em] transition-colors", compare ? "border-brand text-brand" : "border-white/15 text-fg/80 hover:border-white/40")}
          >
            <Columns2 className="size-4" strokeWidth={1.75} aria-hidden />
            {compare ? "Exit compare" : "Before / after"}
          </button>
        </div>
        <p className="px-4 pb-4 text-xs text-faint sm:px-6">{compare ? "Drag across the vehicle (or use the arrow keys) to compare." : "Tap a window on the vehicle, or use the window list, to add or remove tint."}</p>
      </div>

      {/* Controls */}
      <div className="flex flex-col gap-8 border-t border-border bg-[#0e0e10] p-5 sm:p-6 lg:col-span-4 lg:border-l lg:border-t-0">
        {films.length ? (
          <fieldset>
            <legend className="mb-3 text-[11px] font-semibold uppercase tracking-[0.24em] text-faint">1 · Film</legend>
            <div className="grid gap-2">
              {films.map((f) => (
                <label key={f.id} className="relative block">
                  <input type="radio" name="viz-film" value={f.id} checked={filmId === f.id} onChange={() => chooseFilm(f.id)} className="peer sr-only" />
                  <span
                    className={cn(
                      "flex min-h-14 cursor-pointer items-center justify-between gap-3 rounded-sm border px-4 py-3 transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring",
                      filmId === f.id ? "border-brand bg-brand/[0.07]" : "border-white/10 hover:border-white/30",
                    )}
                  >
                    <span>
                      <span className="block font-display text-lg font-semibold uppercase leading-tight tracking-[0.04em] text-fg">{f.name}</span>
                      <span className="text-xs text-muted">{FILM_TECHNOLOGY_LABELS[f.technology] ?? f.technology}</span>
                    </span>
                    {f.tier ? <span className={cn("text-[10px] font-semibold uppercase tracking-[0.22em]", f.tier === "best" ? "text-brand" : "text-faint")}>{TIER_LABEL[f.tier]}</span> : null}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}

        <fieldset>
          <legend className="mb-3 text-[11px] font-semibold uppercase tracking-[0.24em] text-faint">2 · Shade (VLT)</legend>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-3 xl:grid-cols-6">
            {shades.map((v) => (
              <label key={v} className="relative">
                <input type="radio" name="viz-vlt" value={v} checked={vlt === v} onChange={() => setVlt(v)} className="peer sr-only" />
                <span
                  className={cn(
                    "flex min-h-14 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-sm border transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring",
                    vlt === v ? "border-brand" : "border-white/10 hover:border-white/30",
                  )}
                >
                  <span aria-hidden className="h-3 w-8 rounded-[1px] border border-white/15" style={{ background: `linear-gradient(180deg, rgba(90,99,110,1), rgba(28,32,38,1))`, boxShadow: `inset 0 0 0 20px ${hexA(tintColor(film?.technology), tintOpacity(v))}` }} />
                  <span className={cn("tabular text-xs font-semibold", vlt === v ? "text-brand" : "text-fg/80")}>{v}%</span>
                </span>
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-faint">Lower numbers are darker. VLT measures visible light, not heat rejection.</p>
        </fieldset>

        <fieldset>
          <legend className="mb-3 text-[11px] font-semibold uppercase tracking-[0.24em] text-faint">3 · Windows</legend>
          <ul className="divide-y divide-border border-y border-border">
            {COVERAGE.filter((c) => available.includes(c.key)).map((c) => (
              <li key={c.key}>
                <label className="flex min-h-12 cursor-pointer items-center gap-3 text-sm" onMouseEnter={() => setHover(c.key)} onMouseLeave={() => setHover(null)}>
                  <input type="checkbox" checked={selected.includes(c.key)} onChange={() => toggle(c.key)} className="size-4 accent-[var(--brand)]" />
                  <span className="flex-1 text-fg/90">{c.label}</span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>

        <fieldset>
          <legend className="mb-3 text-[11px] font-semibold uppercase tracking-[0.24em] text-faint">4 · Paint</legend>
          <div className="flex flex-wrap items-center gap-2">
            {PAINTS.map((c) => (
              <label key={c.hex} className="relative" title={c.name}>
                <input type="radio" name="viz-paint" value={c.hex} checked={paint === c.hex} onChange={() => setPaint(c.hex)} className="peer sr-only" />
                <span className="sr-only">{c.name}</span>
                <span
                  aria-hidden
                  className={cn("block size-11 cursor-pointer rounded-full border-2 transition-transform peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring", paint === c.hex ? "scale-105 border-brand" : "border-white/15 hover:border-white/40")}
                  style={{ background: `radial-gradient(circle at 35% 30%, rgba(255,255,255,0.45), transparent 45%), ${c.hex}` }}
                />
              </label>
            ))}
            <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-white/15 py-1 pl-1 pr-3 text-xs text-fg/80 hover:border-white/40">
              <input type="color" value={paint} onChange={(e) => setPaint(e.target.value)} className="size-9 cursor-pointer rounded-full border-0 bg-transparent p-0" aria-label="Custom paint color" />
              Custom
            </label>
          </div>
        </fieldset>

        <div className="mt-auto space-y-3 border-t border-border pt-6">
          <button
            type="button"
            onClick={addToQuote}
            disabled={!active.length}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-sm bg-brand px-6 font-display text-[15px] font-semibold uppercase tracking-[0.12em] text-brand-ink transition-[filter] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Add to my quote <ArrowRight className="size-4" strokeWidth={1.75} aria-hidden />
          </button>
          {!active.length ? <p className="text-xs text-warning">Select at least one window to continue.</p> : null}
          <p className="flex gap-2 text-xs leading-relaxed text-muted">
            <Info className="mt-0.5 size-3.5 shrink-0 text-faint" aria-hidden />
            Approximation only. Screens, lighting, glass color and film construction change the real appearance. VLT measures visible light, not heat rejection.
          </p>
        </div>
      </div>
    </div>
  );
}

function hexA(hex: string, alpha: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha.toFixed(2)})`;
}
