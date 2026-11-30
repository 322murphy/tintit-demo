"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Bell, Moon, Plus, Search, Sun, LogOut, MapPin, User } from "lucide-react";
import { logout, setLocation, setTheme } from "@/app/admin/shell-actions";
import { cn, initials } from "@/lib/utils";

function useClickOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);
  return ref;
}

function Menu({ label, icon, children, align = "right", badge }: { label: string; icon: React.ReactNode; children: (close: () => void) => React.ReactNode; align?: "left" | "right"; badge?: number }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const ref = useClickOutside(open, close);
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} aria-label={label} className="relative inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-sm text-muted hover:bg-surface-2 hover:text-fg">
        {icon}
        {badge ? <span className="absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full bg-danger text-[10px] font-bold text-white">{badge > 9 ? "9+" : badge}</span> : null}
      </button>
      {open ? (
        <div role="menu" className={cn("absolute z-50 mt-1 min-w-56 rounded-xl border border-border bg-surface p-1.5 shadow-xl", align === "right" ? "right-0" : "left-0")}>
          {children(close)}
        </div>
      ) : null}
    </div>
  );
}

export function Topbar({
  user,
  theme,
  quickCreate,
  locations,
  activeLocationId,
  notifications,
  unread,
}: {
  user: { name: string; roleName: string; email: string };
  theme: "light" | "dark";
  quickCreate: { href: string; label: string }[];
  locations: { id: string; name: string }[];
  activeLocationId: string | null;
  notifications: { id: string; title: string; body: string | null; link: string | null; createdAt: string; read: boolean }[];
  unread: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const toggleTheme = () =>
    start(async () => {
      const next = theme === "dark" ? "light" : "dark";
      document.getElementById("admin-root")?.classList.toggle("dark", next === "dark");
      await setTheme(next);
      router.refresh();
    });

  const activeName = locations.find((l) => l.id === activeLocationId)?.name ?? "All locations";

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-surface/90 px-3 pl-14 backdrop-blur lg:pl-4">
      <form action="/admin/search" role="search" className="relative flex-1 max-w-md">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden />
        <label htmlFor="global-search" className="sr-only">
          Search customers, vehicles, estimates, jobs, invoices
        </label>
        <input ref={searchRef} id="global-search" name="q" type="search" placeholder="Search everything…  ⌘K" className="h-9 w-full rounded-lg border border-border bg-surface-2 pl-8 pr-3 text-sm placeholder:text-faint focus:bg-surface" />
      </form>

      <div className="ml-auto flex items-center gap-1">
        {locations.length > 1 ? (
          <Menu label="Switch location" icon={<span className="flex items-center gap-1.5"><MapPin className="size-4" /><span className="hidden max-w-32 truncate md:inline">{activeName}</span></span>} align="right">
            {(close) => (
              <div>
                <p className="px-2 py-1 text-xs font-medium text-muted">View data for</p>
                {[{ id: "all", name: "All locations" }, ...locations].map((l) => (
                  <form key={l.id} action={setLocation} onSubmit={close}>
                    <input type="hidden" name="locationId" value={l.id} />
                    <input type="hidden" name="back" value={pathname} />
                    <button type="submit" role="menuitem" className={cn("w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-surface-2", (activeLocationId ?? "all") === l.id && "font-semibold text-fg")}>
                      {l.name}
                    </button>
                  </form>
                ))}
              </div>
            )}
          </Menu>
        ) : null}

        <Menu label="Quick create" icon={<span className="flex items-center gap-1 rounded-md bg-brand px-2 py-1 text-xs font-semibold text-brand-ink"><Plus className="size-3.5" /> New</span>}>
          {(close) => (
            <div>
              {quickCreate.map((q) => (
                <Link key={q.href} href={q.href} onClick={close} role="menuitem" className="block rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2">
                  {q.label}
                </Link>
              ))}
            </div>
          )}
        </Menu>

        <Menu label={`Notifications (${unread} unread)`} icon={<Bell className="size-4" />} badge={unread}>
          {(close) => (
            <div className="w-80">
              <div className="flex items-center justify-between px-2 py-1">
                <p className="text-sm font-semibold">Notifications</p>
                <Link href="/admin/notifications" onClick={close} className="text-xs text-muted hover:text-fg">
                  View all
                </Link>
              </div>
              {notifications.length === 0 ? <p className="px-2 py-6 text-center text-sm text-muted">You’re all caught up.</p> : null}
              <ul className="max-h-80 overflow-y-auto scroll-thin">
                {notifications.map((n) => (
                  <li key={n.id}>
                    <Link href={n.link ?? "/admin/notifications"} onClick={close} className={cn("block rounded-lg px-2 py-2 text-sm hover:bg-surface-2", !n.read && "bg-brand/5")}>
                      <p className={cn("text-fg", !n.read && "font-semibold")}>{n.title}</p>
                      {n.body ? <p className="line-clamp-2 text-xs text-muted">{n.body}</p> : null}
                      <p className="mt-0.5 text-[11px] text-faint">{new Date(n.createdAt).toLocaleString()}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Menu>

        <button type="button" onClick={toggleTheme} disabled={pending} className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-fg" aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}>
          {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </button>

        <Menu label="Account" icon={<span className="flex size-7 items-center justify-center rounded-full bg-surface-3 text-xs font-semibold text-fg">{initials(user.name)}</span>}>
          {() => (
            <div>
              <div className="px-2 py-1.5">
                <p className="text-sm font-semibold">{user.name}</p>
                <p className="text-xs text-muted">
                  {user.roleName} · {user.email}
                </p>
              </div>
              <div className="my-1 h-px bg-border" />
              <Link href="/admin/profile" role="menuitem" className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2">
                <User className="size-4" /> Profile & security
              </Link>
              <Link href="/installer" role="menuitem" className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2">
                <MapPin className="size-4" /> Installer view
              </Link>
              <form action={logout}>
                <button type="submit" role="menuitem" className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-danger hover:bg-surface-2">
                  <LogOut className="size-4" /> Sign out
                </button>
              </form>
            </div>
          )}
        </Menu>
      </div>
    </header>
  );
}
