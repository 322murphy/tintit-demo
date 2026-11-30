"use client";

import { track } from "./track";

/** tel: link that records a phone_click conversion (no number or PII is sent). */
export function PhoneLink({ href, children, className, placement, ...rest }: { href: string; children: React.ReactNode; className?: string; placement?: string } & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href">) {
  return (
    <a href={href} className={className} onClick={() => track("phone_click", placement ? { placement } : {})} {...rest}>
      {children}
    </a>
  );
}
