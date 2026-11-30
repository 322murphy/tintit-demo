"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, Car, FileText, Gift, Home, LayoutDashboard, MessageSquare, Receipt, ShieldCheck, Sparkles, Star, UserRound, Wrench, Truck, History, Upload, ClipboardPlus } from "lucide-react";
import { cn } from "@/lib/utils";

const ICONS = { LayoutDashboard, CalendarDays, FileText, Receipt, Car, ShieldCheck, MessageSquare, Gift, Star, UserRound, Home, Sparkles, Wrench, Truck, History, Upload, ClipboardPlus } as const;
export type NavIcon = keyof typeof ICONS;
export type NavItem = { href: string; label: string; icon: NavIcon };

function active(pathname: string, href: string, root: string) {
  return href === root ? pathname === root : pathname === href || pathname.startsWith(`${href}/`);
}

/** Horizontal scroll pills on mobile, vertical list on desktop. */
export function AppNav({ items, root }: { items: NavItem[]; root: string }) {
  const pathname = usePathname() ?? root;
  return (
    <nav aria-label="Account" className="scroll-thin -mx-4 flex gap-1 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
      {items.map((i) => {
        const Icon = ICONS[i.icon];
        const on = active(pathname, i.href, root);
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={on ? "page" : undefined}
            className={cn(
              "flex shrink-0 items-center gap-2 rounded-full px-3.5 py-2 text-sm font-medium transition-colors lg:rounded-lg lg:px-3",
              on ? "bg-[#121214] text-white" : "text-muted hover:bg-surface-3 hover:text-fg",
            )}
          >
            <Icon className={cn("size-4", on ? "text-[#f5c400]" : "")} aria-hidden />
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
