"use client";

import { Check } from "lucide-react";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";

export function ChoiceCard({
  selected,
  onClick,
  children,
  className,
  disabled,
  label,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "group relative w-full rounded-2xl border bg-surface p-4 text-left transition-all duration-200 sm:p-5",
        "hover:border-border-strong hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2",
        selected ? "border-brand ring-2 ring-brand" : "border-border",
        disabled && "cursor-not-allowed opacity-50 hover:border-border hover:bg-surface",
        className,
      )}
    >
      {selected ? (
        <span className="absolute right-3 top-3 grid size-6 place-items-center rounded-full bg-brand text-brand-ink" aria-hidden>
          <Check className="size-4" strokeWidth={3} />
        </span>
      ) : null}
      {children}
    </button>
  );
}

export function Chip({ selected, onClick, children, badge, disabled, className }: { selected: boolean; onClick: () => void; children: React.ReactNode; badge?: string; disabled?: boolean; className?: string }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors",
        selected ? "border-brand bg-brand text-brand-ink" : "border-border-strong bg-surface text-fg hover:border-fg/40",
        disabled && "cursor-not-allowed opacity-40",
        className,
      )}
    >
      {children}
      {badge ? <span className={cn("rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide", selected ? "bg-brand-ink/15" : "bg-brand/15 text-brand")}>{badge}</span> : null}
    </button>
  );
}

export function StepProgress({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="mt-3 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} aria-label="Quote progress">
      {steps.map((s, i) => (
        <li key={s} aria-current={i === current ? "step" : undefined}>
          <div className={cn("h-1.5 rounded-full transition-colors duration-300", i <= current ? "bg-brand" : "bg-surface-3")} />
          <p className={cn("mt-1.5 hidden truncate text-xs sm:block", i === current ? "font-semibold text-fg" : "text-muted")}>{s}</p>
        </li>
      ))}
    </ol>
  );
}

/** Re-mounts on change so price updates get a subtle rise-in. */
export function Amount({ cents, className }: { cents: number; className?: string }) {
  return (
    <span key={cents} className={cn("tabular inline-block animate-[rise_0.35s_ease-out_both]", className)}>
      {formatCents(cents)}
    </span>
  );
}

export function SectionTitle({ title, description }: { title: string; description?: React.ReactNode }) {
  return (
    <div className="mb-4">
      <h2 className="font-display text-lg font-bold uppercase tracking-wide text-fg sm:text-xl">{title}</h2>
      {description ? <p className="mt-1 text-sm text-muted">{description}</p> : null}
    </div>
  );
}

export function Honeypot() {
  return (
    <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
      <label>
        Company website
        <input type="text" name="company_website" tabIndex={-1} autoComplete="off" defaultValue="" />
      </label>
    </div>
  );
}

export function Consents() {
  return (
    <div className="space-y-3 rounded-2xl border border-border bg-surface p-4 text-sm">
      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" name="marketingEmail" className="mt-0.5 size-5 shrink-0 accent-[var(--brand)]" />
        <span>Email me occasional offers and tips. Optional — unsubscribe anytime.</span>
      </label>
      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" name="marketingSms" className="mt-0.5 size-5 shrink-0 accent-[var(--brand)]" />
        <span>Text me occasional offers. Optional — reply STOP to opt out. Msg &amp; data rates may apply.</span>
      </label>
      <p className="text-xs text-muted">By submitting, you agree we may contact you by text, email or phone about this request and any appointment you book. These service messages aren&apos;t marketing.</p>
    </div>
  );
}
