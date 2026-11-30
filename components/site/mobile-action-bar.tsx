"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarCheck, Calculator, Phone } from "lucide-react";
import { track } from "./track";

/** Thumb-reach actions on small screens. Hidden on the quote and booking flows, which have their own footer actions. */
export function MobileActionBar({ phone }: { phone: { display: string; href: string } | null }) {
  const pathname = usePathname() ?? "/";
  if (pathname.startsWith("/quote") || pathname.startsWith("/book")) return null;
  const item = "flex min-h-14 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold uppercase tracking-[0.14em]";
  return (
    <>
      <div aria-hidden className="h-[calc(3.5rem+env(safe-area-inset-bottom))] md:hidden" />
      <nav aria-label="Quick actions" className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-bg/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
        <div className="flex divide-x divide-border">
          {phone ? (
            <a href={phone.href} onClick={() => track("phone_click", { placement: "mobile_bar" })} className={`${item} text-fg/85`}>
              <Phone className="size-5 text-brand" strokeWidth={1.75} aria-hidden />
              Call
            </a>
          ) : null}
          <Link href="/quote" className={`${item} bg-brand text-brand-ink`}>
            <Calculator className="size-5" strokeWidth={1.75} aria-hidden />
            Quote
          </Link>
          <Link href="/book" className={`${item} text-fg/85`}>
            <CalendarCheck className="size-5 text-brand" strokeWidth={1.75} aria-hidden />
            Book
          </Link>
        </div>
      </nav>
    </>
  );
}
