"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import * as Icons from "lucide-react";
import { cn } from "@/lib/utils";

type Item = { href: string; label: string; icon: string; group: string };

function Icon({ name, className }: { name: string; className?: string }) {
  const C = (Icons as unknown as Record<string, React.ComponentType<{ className?: string }>>)[name] ?? Icons.Circle;
  return <C className={className} aria-hidden />;
}

export function Sidebar({ items, companyName, collapsedDefault }: { items: Item[]; companyName: string; collapsedDefault: boolean }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(collapsedDefault);
  const [mobileOpen, setMobileOpen] = useState(false);
  useEffect(() => setMobileOpen(false), [pathname]);
  useEffect(() => {
    document.cookie = `tintit_sidebar=${collapsed ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`;
  }, [collapsed]);

  const groups = Array.from(new Set(items.map((i) => i.group)));
  const isActive = (href: string) => (href === "/admin" ? pathname === "/admin" : pathname === href || pathname.startsWith(`${href}/`));

  const nav = (compact: boolean) => (
    <nav aria-label="Main" className="flex-1 overflow-y-auto px-2 py-3 scroll-thin">
      {groups.map((g) => (
        <div key={g} className="mb-3">
          {!compact ? <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-faint">{g}</p> : <div className="mx-2 mb-1 h-px bg-border" />}
          <ul className="space-y-0.5">
            {items
              .filter((i) => i.group === g)
              .map((i) => {
                const active = isActive(i.href);
                return (
                  <li key={i.href}>
                    <Link
                      href={i.href}
                      title={compact ? i.label : undefined}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors",
                        active ? "bg-brand text-brand-ink font-semibold" : "text-muted hover:bg-surface-2 hover:text-fg",
                        compact && "justify-center px-0",
                      )}
                    >
                      <Icon name={i.icon} className="size-4 shrink-0" />
                      {!compact ? <span className="truncate">{i.label}</span> : <span className="sr-only">{i.label}</span>}
                    </Link>
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
    </nav>
  );

  return (
    <>
      <button type="button" onClick={() => setMobileOpen(true)} className="fixed left-3 top-3 z-40 rounded-lg border border-border bg-surface p-2 shadow lg:hidden" aria-label="Open navigation">
        <Icons.Menu className="size-5" />
      </button>
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 flex-col border-r border-border bg-surface">
            <div className="flex h-14 items-center justify-between border-b border-border px-3">
              <Brand companyName={companyName} />
              <button type="button" onClick={() => setMobileOpen(false)} aria-label="Close navigation" className="rounded-md p-1.5 hover:bg-surface-2">
                <Icons.X className="size-5" />
              </button>
            </div>
            {nav(false)}
          </aside>
        </div>
      ) : null}
      <aside className={cn("sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border bg-surface transition-[width] lg:flex", collapsed ? "w-16" : "w-60")}>
        <div className={cn("flex h-14 items-center border-b border-border", collapsed ? "justify-center" : "justify-between px-3")}>
          {!collapsed ? <Brand companyName={companyName} /> : null}
          <button type="button" onClick={() => setCollapsed((c) => !c)} className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-fg" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
            {collapsed ? <Icons.PanelLeftOpen className="size-4" /> : <Icons.PanelLeftClose className="size-4" />}
          </button>
        </div>
        {nav(collapsed)}
      </aside>
    </>
  );
}

function Brand({ companyName }: { companyName: string }) {
  return (
    <Link href="/admin" className="flex items-center gap-2" aria-label={`${companyName} dashboard`}>
      <span className="rounded-md bg-[#0a0a0b] px-1.5 py-1">
        <img src="/brand/tint-it-logo.png" alt="" className="h-5 w-auto" />
      </span>
      <span className="text-xs font-semibold uppercase tracking-wider text-muted">Business OS</span>
    </Link>
  );
}
