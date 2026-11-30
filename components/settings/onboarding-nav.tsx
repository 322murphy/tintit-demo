"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { ONBOARDING_STEPS } from "./onboarding-steps";

export function OnboardingNav({ completed }: { completed: string[] }) {
  const pathname = usePathname();
  const active = pathname.split("/")[3] ?? "";
  return (
    <nav aria-label="Setup steps">
      <ol className="space-y-0.5">
        {ONBOARDING_STEPS.map((s, i) => {
          const done = completed.includes(s.key);
          const current = active === s.key;
          return (
            <li key={s.key}>
              <Link href={`/admin/onboarding/${s.key}`} aria-current={current ? "step" : undefined} className={cn("flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm", current ? "bg-brand/15 font-semibold ring-1 ring-brand/40" : "hover:bg-surface-2")}>
                <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold", done ? "bg-success text-white" : current ? "bg-brand text-brand-ink" : "bg-surface-3 text-muted")}>
                  {done ? <Check className="size-3" aria-label="Complete" /> : i + 1}
                </span>
                <span className={cn("truncate", done && !current && "text-muted")}>{s.title}</span>
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
