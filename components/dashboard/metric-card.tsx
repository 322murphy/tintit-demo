import Link from "next/link";
import { Info } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * KPI tile with an accessible "how is this calculated" disclosure. Uses
 * <details> so it works without JavaScript and with the keyboard.
 */
export function MetricCard({
  label,
  value,
  sub,
  trend,
  definition,
  href,
  badge,
  className,
  emphasis,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  trend?: { value: string; up: boolean; invert?: boolean } | null;
  definition?: string;
  href?: string;
  badge?: React.ReactNode;
  className?: string;
  emphasis?: boolean;
}) {
  const good = trend ? (trend.invert ? !trend.up : trend.up) : true;
  return (
    <div className={cn("relative flex min-h-[112px] flex-col rounded-xl border border-border bg-surface p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)]", emphasis && "border-brand/40 ring-1 ring-brand/20", className)}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
          {href ? (
            <Link href={href} className="hover:text-fg hover:underline">
              {label}
            </Link>
          ) : (
            label
          )}
        </p>
        <div className="flex items-center gap-1">
          {badge}
          {definition ? (
            <details className="group relative">
              <summary className="flex size-5 cursor-pointer list-none items-center justify-center rounded-full text-faint hover:bg-surface-2 hover:text-fg [&::-webkit-details-marker]:hidden" aria-label={`How ${label} is calculated`}>
                <Info className="size-3.5" aria-hidden />
              </summary>
              <div role="note" className="absolute right-0 top-6 z-30 w-72 rounded-lg border border-border bg-surface p-3 text-xs leading-relaxed text-muted shadow-xl">
                <p className="mb-1 font-semibold text-fg">{label}</p>
                {definition}
              </div>
            </details>
          ) : null}
        </div>
      </div>
      <p className="tabular mt-2 text-2xl font-semibold tracking-tight text-fg">{value}</p>
      <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-1 text-xs text-muted">
        {trend ? <span className={cn("tabular font-medium", good ? "text-success" : "text-danger")}>{trend.value}</span> : null}
        {sub}
      </div>
    </div>
  );
}

export function SectionTitle({ children, hint }: { children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="mb-3 mt-8 flex items-baseline justify-between gap-3 first:mt-0">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">{children}</h2>
      {hint ? <p className="text-xs text-faint">{hint}</p> : null}
    </div>
  );
}
