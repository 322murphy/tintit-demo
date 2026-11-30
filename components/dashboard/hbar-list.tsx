import Link from "next/link";
import { cn } from "@/lib/utils";

/** Lightweight horizontal bar list (server-rendered, no chart library). */
export function HBarList({ items, empty = "No data for this period.", className }: { items: { key: string; label: React.ReactNode; value: number; display: React.ReactNode; secondary?: React.ReactNode; href?: string }[]; empty?: string; className?: string }) {
  const max = Math.max(1, ...items.map((i) => Math.abs(i.value)));
  if (!items.length || items.every((i) => !i.value)) return <p className="py-6 text-center text-sm text-muted">{empty}</p>;
  return (
    <ul className={cn("space-y-2.5", className)}>
      {items.map((i) => {
        const pct = Math.max(2, Math.round((Math.abs(i.value) / max) * 100));
        const label = i.href ? (
          <Link href={i.href} className="hover:underline">
            {i.label}
          </Link>
        ) : (
          i.label
        );
        return (
          <li key={i.key}>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate text-fg">{label}</span>
              <span className="tabular shrink-0 text-right font-medium text-fg">
                {i.display}
                {i.secondary ? <span className="ml-2 text-xs font-normal text-muted">{i.secondary}</span> : null}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
              <div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
