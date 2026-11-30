 
import Link from "next/link";
import { LogOut } from "lucide-react";
import { DemoRibbon } from "@/components/demo-ribbon";
import { AppNav, type NavItem } from "./nav";

/** Light, mobile-first app shell shared by the customer and partner portals. */
export function AppShell({
  root,
  title,
  logoUrl,
  companyName,
  user,
  nav,
  logout,
  children,
}: {
  root: string;
  title: string;
  logoUrl: string;
  companyName: string;
  user: { name: string; subtitle?: string | null } | null;
  nav: NavItem[] | null;
  logout?: () => Promise<void>;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-bg text-fg">
      <DemoRibbon />
      <header className="bg-[#0a0a0b] text-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href={root} className="flex min-w-0 items-center gap-3">
            <img src={logoUrl} alt={companyName} className="h-8 w-auto sm:h-9" />
            <span className="hidden border-l border-white/20 pl-3 text-xs font-semibold uppercase tracking-[0.2em] text-white/70 sm:inline">{title}</span>
          </Link>
          {user ? (
            <div className="flex items-center gap-3">
              <div className="hidden text-right text-xs leading-tight sm:block">
                <p className="font-semibold">{user.name}</p>
                {user.subtitle ? <p className="text-white/55">{user.subtitle}</p> : null}
              </div>
              {logout ? (
                <form action={logout}>
                  <button type="submit" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/15 px-3 text-xs font-semibold text-white/85 hover:bg-white/10">
                    <LogOut className="size-3.5" aria-hidden /> Sign out
                  </button>
                </form>
              ) : null}
            </div>
          ) : (
            <Link href="/" className="text-xs font-semibold text-white/70 hover:text-white">
              Back to website
            </Link>
          )}
        </div>
        <div className="h-1 bg-[#f5c400]" />
      </header>
      {nav ? (
        <div className="mx-auto max-w-6xl gap-8 px-4 py-6 sm:px-6 lg:grid lg:grid-cols-[210px_minmax(0,1fr)] lg:py-8">
          <div className="mb-5 lg:mb-0">
            <div className="lg:sticky lg:top-6">
              <AppNav items={nav} root={root} />
            </div>
          </div>
          <main id="main" className="min-w-0">
            {children}
          </main>
        </div>
      ) : (
        <main id="main" className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
          {children}
        </main>
      )}
    </div>
  );
}

export function PortalTitle({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-3xl font-bold uppercase leading-none">{title}</h1>
        {description ? <p className="mt-1.5 text-sm text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}
