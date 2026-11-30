import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

/** Customer-friendly stage tracker. `index` 0..stages.length; stages.length = all done. */
export function JobProgress({ stages, index, compact }: { stages: readonly string[]; index: number; compact?: boolean }) {
  if (index < 0) return <p className="text-sm text-muted">This job was cancelled.</p>;
  return (
    <ol className="grid" style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(0, 1fr))` }} aria-label="Job progress">
      {stages.map((s, i) => {
        const done = i < index || index >= stages.length;
        const current = i === index;
        return (
          <li key={s} className="relative flex flex-col items-center text-center" aria-current={current ? "step" : undefined}>
            {i > 0 ? <span className={cn("absolute right-1/2 top-3.5 h-0.5 w-full -translate-y-1/2", done || current ? "bg-[#121214]" : "bg-border-strong")} aria-hidden /> : null}
            <span
              className={cn(
                "relative z-10 grid size-7 place-items-center rounded-full border-2 text-[11px] font-bold",
                done ? "border-[#121214] bg-[#121214] text-[#f5c400]" : current ? "border-[#121214] bg-[#f5c400] text-[#121214]" : "border-border-strong bg-surface text-faint",
              )}
            >
              {done ? <Check className="size-3.5" strokeWidth={3} aria-hidden /> : i + 1}
            </span>
            {!compact || current ? <span className={cn("mt-1.5 text-[11px] leading-tight", current ? "font-semibold text-fg" : "text-muted", compact && "whitespace-nowrap")}>{s}</span> : null}
            <span className="sr-only">{done ? " (done)" : current ? " (current)" : ""}</span>
          </li>
        );
      })}
    </ol>
  );
}
