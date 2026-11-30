import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { LogOut } from "lucide-react";
import { getDb } from "@/lib/db";
import { requireStaff } from "@/lib/auth/session";
import { getLocations } from "@/lib/services/core";
import { logout } from "@/app/admin/shell-actions";
import { DemoRibbon } from "@/components/demo-ribbon";
import { OnlineIndicator } from "@/components/ops/misc";
import { initials } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: { default: "Installer", template: "%s · TINT it Installer" }, robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: "#0a0a0b", width: "device-width", initialScale: 1 };

export default async function InstallerLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireStaff("jobs.view");
  const db = await getDb();
  const locs = await getLocations(db, ctx.orgId, { activeOnly: true, ids: ctx.locationIds });
  return (
    <div className="dark min-h-screen bg-bg text-fg">
      <DemoRibbon />
      <header className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-4 py-2.5">
          <Link href="/installer" className="flex min-h-12 items-center gap-2 rounded-lg pr-2" aria-label="Installer home">
            <img src="/brand/tint-it-logo.png" alt="TINT it" className="h-7 w-auto" />
            <span className="rounded bg-brand px-1.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-brand-ink">Installer</span>
          </Link>
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <span className="hidden size-10 items-center justify-center rounded-full bg-surface-3 text-sm font-bold sm:flex">{initials(ctx.name)}</span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{ctx.name}</p>
              <p className="truncate text-xs text-muted">{locs.length ? locs.map((l) => l.name).join(" · ") : "No location assigned"}</p>
            </div>
          </div>
          <OnlineIndicator />
          <form action={logout}>
            <button type="submit" className="inline-flex h-12 items-center gap-2 rounded-lg border border-border-strong px-4 text-sm font-semibold hover:bg-surface-2">
              <LogOut className="size-4" aria-hidden /> Sign out
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-5">{children}</main>
    </div>
  );
}
