"use client";

import { useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** Accessible tabs (arrow keys, Home/End). Panels are server-rendered and passed in. */
export function Tabs({ tabs, label }: { tabs: { key: string; label: string; panel: React.ReactNode }[]; label: string }) {
  const [active, setActive] = useState(tabs[0]?.key);
  const base = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const focusTab = (i: number) => {
    const idx = (i + tabs.length) % tabs.length;
    setActive(tabs[idx].key);
    refs.current[idx]?.focus();
  };

  return (
    <div>
      <div role="tablist" aria-label={label} className="mb-10 flex gap-1 border-b border-border">
        {tabs.map((t, i) => {
          const selected = t.key === active;
          return (
            <button
              key={t.key}
              ref={(el) => {
                refs.current[i] = el;
              }}
              role="tab"
              type="button"
              id={`${base}-tab-${t.key}`}
              aria-selected={selected}
              aria-controls={`${base}-panel-${t.key}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActive(t.key)}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight") focusTab(i + 1);
                else if (e.key === "ArrowLeft") focusTab(i - 1);
                else if (e.key === "Home") focusTab(0);
                else if (e.key === "End") focusTab(tabs.length - 1);
                else return;
                e.preventDefault();
              }}
              className={cn(
                "-mb-px min-h-12 border-b-2 px-4 font-display text-lg font-semibold uppercase tracking-[0.08em] transition-colors sm:px-6",
                selected ? "border-brand text-fg" : "border-transparent text-fg/50 hover:text-fg",
              )}
            >
              {t.label}
            </button>
          );
        })}
      </div>
      {tabs.map((t) => (
        <div key={t.key} role="tabpanel" id={`${base}-panel-${t.key}`} aria-labelledby={`${base}-tab-${t.key}`} hidden={t.key !== active} tabIndex={0} className="outline-none">
          {t.panel}
        </div>
      ))}
    </div>
  );
}
