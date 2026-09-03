import Link from "next/link";
import Image from "next/image";
import { getCompanySettings } from "@/lib/settings";
import { isDbConfigured } from "@/lib/db";

const NAV = [
  { href: "/automotive", label: "Automotive" },
  { href: "/ceramic", label: "Ceramic" },
  { href: "/packages", label: "Packages" },
  { href: "/gallery", label: "Gallery" },
  { href: "/reviews", label: "Reviews" },
  { href: "/faq", label: "FAQ" },
  { href: "/contact", label: "Contact" },
];

export async function SiteHeader() {
  const company = isDbConfigured() ? await getCompanySettings().catch(() => null) : null;
  const phone = company?.phone;
  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-black/80 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
        <Link href="/" className="flex items-center gap-3">
          <Image src="/brand/tint-it-logo.png" alt="TINT it" width={140} height={40} className="h-10 w-auto" />
        </Link>
        <nav className="hidden items-center gap-5 text-sm text-white/80 md:flex">
          {NAV.map((item) => (
            <Link key={item.href} href={item.href} className="hover:text-[#F5C400]">
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          {phone ? (
            <a href={`tel:${phone}`} className="hidden text-sm font-semibold text-[#F5C400] sm:block">
              Call now
            </a>
          ) : null}
          <Link href="/quote" className="rounded-md bg-[#F5C400] px-3 py-2 text-sm font-bold text-black">
            Get instant quote
          </Link>
        </div>
      </div>
    </header>
  );
}

export async function SiteFooter() {
  const company = isDbConfigured() ? await getCompanySettings().catch(() => null) : null;
  return (
    <footer className="border-t border-white/10 bg-black px-4 py-10 text-sm text-white/60">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 md:flex-row md:justify-between">
        <div>
          <Image src="/brand/tint-it-logo.png" alt="TINT it" width={120} height={36} className="h-9 w-auto" />
          <p className="mt-3 max-w-sm">Premium window tint. Humans install. Software handles the rest.</p>
        </div>
        <div className="grid grid-cols-2 gap-8">
          <div className="flex flex-col gap-2">
            <Link href="/automotive">Automotive</Link>
            <Link href="/residential">Residential</Link>
            <Link href="/commercial">Commercial</Link>
            <Link href="/windshield">Windshield</Link>
          </div>
          <div className="flex flex-col gap-2">
            <Link href="/booking">Book appointment</Link>
            <Link href="/portal/login">Customer portal</Link>
            <Link href="/financing">Financing</Link>
            <Link href="/login">Staff login</Link>
          </div>
        </div>
      </div>
      <p className="mx-auto mt-8 max-w-6xl text-xs text-white/40">
        © {new Date().getFullYear()} {company?.name ?? "TINT it"}. All rights reserved.
      </p>
    </footer>
  );
}

export function JsonLd({ data }: { data: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />;
}
