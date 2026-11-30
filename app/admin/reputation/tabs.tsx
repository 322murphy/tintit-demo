"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/admin/reputation", label: "Feedback inbox" },
  { href: "/admin/reputation/invitations", label: "Review invitations" },
];

export function ReputationTabs() {
  const pathname = usePathname();
  const active = (href: string) => (href === "/admin/reputation" ? pathname === href || pathname.startsWith("/admin/reputation/feedback") : pathname.startsWith(href));
  return (
    <nav className="mb-5 flex gap-1 overflow-x-auto border-b border-border scroll-thin" aria-label="Reputation sections">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} aria-current={active(t.href) ? "page" : undefined} className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium", active(t.href) ? "border-brand text-fg" : "border-transparent text-muted hover:text-fg")}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
