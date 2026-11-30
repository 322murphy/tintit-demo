"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Menu, Phone, X, ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { track } from "./track";

export type NavLink = { label: string; href: string; description?: string | null };

type HeaderProps = {
  logoUrl: string;
  companyName: string;
  phone: { display: string; href: string } | null;
  automotive: NavLink[];
  primary: NavLink[];
  secondary: NavLink[];
  accounts: NavLink[];
};

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SiteHeader({ logoUrl, companyName, phone, automotive, primary, secondary, accounts }: HeaderProps) {
  const pathname = usePathname() ?? "/";
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className={cn("sticky top-0 z-40 border-b bg-bg transition-[border-color,box-shadow] duration-300", scrolled ? "border-border shadow-[0_12px_32px_-16px_rgba(0,0,0,0.9)]" : "border-white/[0.06]")}>
      <div className="mx-auto flex h-[72px] w-full max-w-7xl items-center gap-4 px-5 sm:px-8 xl:h-20">
        <Link href="/" className="-ml-1 flex shrink-0 items-center rounded-sm p-1" aria-label={`${companyName} home`}>
          <img src={logoUrl} alt={companyName} width={1024} height={336} className="h-9 w-auto mix-blend-lighten [filter:contrast(1.15)] xl:h-11" />
        </Link>

        <nav aria-label="Main" className="ml-2 hidden flex-1 items-center xl:flex 2xl:ml-6">
          <ul className="flex items-center">
            {automotive.length ? (
              <li>
                <AutomotiveMenu items={automotive} pathname={pathname} />
              </li>
            ) : null}
            {primary.map((l) => (
              <li key={l.href}>
                <NavItem href={l.href} active={isActive(pathname, l.href)}>
                  {l.label}
                </NavItem>
              </li>
            ))}
          </ul>
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {phone ? (
            <a
              href={phone.href}
              onClick={() => track("phone_click", { placement: "header" })}
              className="hidden min-h-11 items-center gap-2 rounded-sm px-2 text-sm font-medium text-fg/90 hover:text-fg sm:inline-flex"
            >
              <Phone className="size-4 text-brand" strokeWidth={1.75} aria-hidden />
              <span className="tabular hidden 2xl:inline">{phone.display}</span>
              <span className="sr-only 2xl:hidden">Call {phone.display}</span>
            </a>
          ) : null}
          <Link
            href="/book"
            className="hidden min-h-11 items-center whitespace-nowrap rounded-sm border border-white/20 px-4 font-display text-[15px] font-semibold uppercase tracking-[0.12em] text-fg transition-colors hover:border-white/60 lg:inline-flex"
          >
            Book
          </Link>
          <Link
            href="/quote"
            className="hidden min-h-11 items-center gap-2 whitespace-nowrap rounded-sm bg-brand px-4 font-display text-[15px] font-semibold uppercase tracking-[0.12em] text-brand-ink transition-[filter] hover:brightness-110 sm:inline-flex"
          >
            Instant quote
          </Link>
          <MobileNav logoUrl={logoUrl} companyName={companyName} phone={phone} automotive={automotive} primary={primary} secondary={secondary} accounts={accounts} pathname={pathname} />
        </div>
      </div>
    </header>
  );
}

function NavItem({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex min-h-11 items-center whitespace-nowrap px-2.5 font-display text-[15px] font-medium uppercase tracking-[0.1em] transition-colors 2xl:px-3.5",
        active ? "text-fg" : "text-fg/65 hover:text-fg",
        "after:absolute after:inset-x-2.5 after:bottom-1.5 after:h-0.5 after:origin-left after:bg-brand after:transition-transform",
        active ? "after:scale-x-100" : "after:scale-x-0",
      )}
    >
      {children}
    </Link>
  );
}

function AutomotiveMenu({ items, pathname }: { items: NavLink[]; pathname: string }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const panelId = useId();
  const active = items.some((i) => isActive(pathname, i.href));

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        btn.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const enter = () => {
    if (timer.current) clearTimeout(timer.current);
    setOpen(true);
  };
  const leave = () => {
    timer.current = setTimeout(() => setOpen(false), 140);
  };

  return (
    <div
      ref={wrap}
      className="relative"
      onMouseEnter={enter}
      onMouseLeave={leave}
      onBlur={(e) => {
        if (!wrap.current?.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        ref={btn}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "relative flex min-h-11 items-center gap-1 whitespace-nowrap px-2.5 font-display text-[15px] font-medium uppercase tracking-[0.1em] transition-colors 2xl:px-3.5",
          active || open ? "text-fg" : "text-fg/65 hover:text-fg",
          "after:absolute after:inset-x-2.5 after:bottom-1.5 after:h-0.5 after:origin-left after:bg-brand after:transition-transform",
          active ? "after:scale-x-100" : "after:scale-x-0",
        )}
      >
        Automotive
        <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} strokeWidth={2} aria-hidden />
      </button>
      <div id={panelId} hidden={!open} className="absolute left-0 top-full z-50 pt-3">
        <div className="w-[560px] overflow-hidden rounded-sm border border-border bg-surface/95 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.8)] backdrop-blur-xl">
          <div className="h-px bg-gradient-to-r from-brand via-brand/40 to-transparent" />
          <ul className="grid grid-cols-2 gap-px bg-border/60 p-px">
            {items.map((l) => (
              <li key={l.href} className="bg-surface">
                <Link
                  href={l.href}
                  aria-current={isActive(pathname, l.href) ? "page" : undefined}
                  className="group flex h-full min-h-11 flex-col gap-1 px-5 py-4 transition-colors hover:bg-surface-2"
                >
                  <span className="flex items-center justify-between font-display text-base font-semibold uppercase tracking-[0.06em] text-fg">
                    {l.label}
                    <ArrowRight className="size-4 -translate-x-1 text-brand opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100" strokeWidth={1.75} aria-hidden />
                  </span>
                  {l.description ? <span className="text-xs leading-relaxed text-muted">{l.description}</span> : null}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function MobileNav({ logoUrl, companyName, phone, automotive, primary, secondary, accounts, pathname }: HeaderProps & { pathname: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  const close = useCallback(() => {
    ref.current?.close();
  }, []);

  useEffect(() => {
    close();
  }, [pathname, close]);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1280px)");
    const onChange = () => mq.matches && close();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [close]);

  const services = primary.filter((l) => ["/residential-window-tint", "/commercial-window-tint", "/fleet-dealership"].includes(l.href));
  const explore = [...primary.filter((l) => !services.includes(l)), ...secondary];

  return (
    <>
      <button
        ref={trigger}
        type="button"
        onClick={() => {
          ref.current?.showModal();
          setOpen(true);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="inline-flex size-11 items-center justify-center rounded-sm border border-white/15 text-fg hover:border-white/40 xl:hidden"
      >
        <Menu className="size-5" strokeWidth={1.75} aria-hidden />
        <span className="sr-only">Open menu</span>
      </button>
      <dialog
        ref={ref}
        aria-label="Site menu"
        onClose={() => {
          setOpen(false);
          trigger.current?.focus();
        }}
        onClick={(e) => {
          if (e.target === ref.current) close();
        }}
        className="dark theme-site fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-md overflow-y-auto border-l border-border bg-bg p-0 text-fg backdrop:bg-black/70"
      >
        {open ? (
          <div className="flex min-h-full flex-col">
            <div className="sticky top-0 z-10 flex h-[72px] items-center justify-between border-b border-border bg-bg px-5">
              <img src={logoUrl} alt={companyName} width={1024} height={336} className="h-8 w-auto mix-blend-lighten [filter:contrast(1.15)]" />
              <button type="button" onClick={close} className="inline-flex size-11 items-center justify-center rounded-sm border border-white/15 hover:border-white/40">
                <X className="size-5" strokeWidth={1.75} aria-hidden />
                <span className="sr-only">Close menu</span>
              </button>
            </div>
            <nav aria-label="Mobile" className="flex-1 px-5 py-6">
              <DrawerGroup title="Automotive" links={automotive} pathname={pathname} large />
              <DrawerGroup title="Homes & business" links={services} pathname={pathname} large />
              <DrawerGroup title="Explore" links={explore} pathname={pathname} />
              <DrawerGroup title="Accounts" links={accounts} pathname={pathname} />
            </nav>
            <div className="sticky bottom-0 grid gap-2 border-t border-border bg-bg/95 p-5 backdrop-blur">
              <Link href="/quote" className="flex min-h-12 items-center justify-center rounded-sm bg-brand font-display text-base font-semibold uppercase tracking-[0.12em] text-brand-ink">
                Instant quote
              </Link>
              <div className="grid grid-cols-2 gap-2">
                <Link href="/book" className="flex min-h-12 items-center justify-center rounded-sm border border-white/20 font-display text-base font-semibold uppercase tracking-[0.12em]">
                  Book
                </Link>
                {phone ? (
                  <a href={phone.href} onClick={() => track("phone_click", { placement: "drawer" })} className="flex min-h-12 items-center justify-center gap-2 rounded-sm border border-white/20 font-display text-base font-semibold uppercase tracking-[0.12em]">
                    <Phone className="size-4 text-brand" strokeWidth={1.75} aria-hidden /> Call
                  </a>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </dialog>
    </>
  );
}

function DrawerGroup({ title, links, pathname, large }: { title: string; links: NavLink[]; pathname: string; large?: boolean }) {
  if (!links.length) return null;
  return (
    <div className="mb-8">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.28em] text-faint">{title}</p>
      <ul className={large ? "divide-y divide-border border-y border-border" : "grid grid-cols-2 gap-x-4"}>
        {links.map((l) => {
          const active = isActive(pathname, l.href);
          return (
            <li key={l.href}>
              <Link
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-12 items-center justify-between gap-3",
                  large ? "font-display text-xl font-semibold uppercase tracking-[0.04em]" : "text-[15px]",
                  active ? "text-brand" : "text-fg/85 hover:text-fg",
                )}
              >
                {l.label}
                {large ? <ArrowRight className="size-4 text-faint" strokeWidth={1.5} aria-hidden /> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
