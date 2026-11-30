"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/admin/cms", label: "Pages" },
  { href: "/admin/cms/blog", label: "Blog" },
  { href: "/admin/cms/faqs", label: "FAQs" },
  { href: "/admin/cms/testimonials", label: "Testimonials" },
  { href: "/admin/cms/gallery", label: "Gallery" },
  { href: "/admin/cms/media", label: "Media" },
  { href: "/admin/cms/navigation", label: "Navigation" },
  { href: "/admin/cms/redirects", label: "Redirects" },
  { href: "/admin/cms/announcements", label: "Announcements" },
  { href: "/admin/cms/areas", label: "Service areas" },
  { href: "/admin/cms/guidance", label: "Tint guidance" },
];

export function CmsTabs() {
  const pathname = usePathname();
  const active = (href: string) => (href === "/admin/cms" ? pathname === "/admin/cms" || pathname.startsWith("/admin/cms/pages") : pathname.startsWith(href));
  return (
    <nav className="mb-5 flex gap-1 overflow-x-auto border-b border-border scroll-thin" aria-label="Website CMS sections">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} aria-current={active(t.href) ? "page" : undefined} className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium", active(t.href) ? "border-brand text-fg" : "border-transparent text-muted hover:text-fg")}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
