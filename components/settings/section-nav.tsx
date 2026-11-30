"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { inputClass } from "@/components/ui/field";

type Item = { key: string; label: string; group: string };

/** Settings section navigation: a select on small screens, a grouped list on large screens. */
export function SettingsNav({ items }: { items: Item[] }) {
  const pathname = usePathname();
  const router = useRouter();
  const active = pathname.split("/")[3] ?? "";
  const groups = Array.from(new Set(items.map((i) => i.group)));
  return (
    <>
      <div className="lg:hidden">
        <label htmlFor="settings-section" className="sr-only">
          Settings section
        </label>
        <select id="settings-section" className={inputClass} value={active} onChange={(e) => router.push(e.target.value ? `/admin/settings/${e.target.value}` : "/admin/settings")}>
          <option value="">All settings</option>
          {groups.map((g) => (
            <optgroup key={g} label={g}>
              {items
                .filter((i) => i.group === g)
                .map((i) => (
                  <option key={i.key} value={i.key}>
                    {i.label}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </div>
      <nav aria-label="Settings sections" className="hidden lg:block">
        <Link href="/admin/settings" aria-current={active === "" ? "page" : undefined} className={cn("mb-3 block rounded-lg px-2.5 py-1.5 text-sm", active === "" ? "bg-surface-3 font-semibold text-fg" : "text-muted hover:bg-surface-2 hover:text-fg")}>
          Overview
        </Link>
        {groups.map((g) => (
          <div key={g} className="mb-3">
            <p className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-faint">{g}</p>
            <ul className="space-y-0.5">
              {items
                .filter((i) => i.group === g)
                .map((i) => (
                  <li key={i.key}>
                    <Link
                      href={`/admin/settings/${i.key}`}
                      aria-current={active === i.key ? "page" : undefined}
                      className={cn("block rounded-lg px-2.5 py-1.5 text-sm", active === i.key ? "bg-brand/15 font-semibold text-fg ring-1 ring-brand/40" : "text-muted hover:bg-surface-2 hover:text-fg")}
                    >
                      {i.label}
                    </Link>
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </nav>
    </>
  );
}
