"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/admin/marketing", label: "Campaigns" },
  { href: "/admin/marketing/discounts", label: "Discount codes" },
  { href: "/admin/marketing/referrals", label: "Referrals" },
  { href: "/admin/marketing/lists", label: "Contact lists" },
  { href: "/admin/marketing/opt-outs", label: "Opt-outs" },
];

export function MarketingTabs() {
  const pathname = usePathname();
  const active = (href: string) => (href === "/admin/marketing" ? pathname === href || pathname.startsWith("/admin/marketing/campaigns") : pathname.startsWith(href));
  return (
    <nav className="mb-5 flex gap-1 overflow-x-auto border-b border-border scroll-thin" aria-label="Marketing sections">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} aria-current={active(t.href) ? "page" : undefined} className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium", active(t.href) ? "border-brand text-fg" : "border-transparent text-muted hover:text-fg")}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
