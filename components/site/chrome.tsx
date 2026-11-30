import Link from "next/link";
import { ArrowRight, Mail, MapPin, Phone } from "lucide-react";
import { compactHours, locationAddress, openStatus, zoneLabel } from "@/lib/services/site";
import type { SiteContext } from "./data";
import type { NavLink } from "./header";
import { PhoneLink } from "./phone-link";
import { Container } from "./ui";
import { cn } from "@/lib/utils";

/* Server-rendered site chrome: navigation model, announcement, utility bar and footer. */

const AUTOMOTIVE: [string, string][] = [
  ["automotive-window-tint", "Automotive window tint"],
  ["ceramic-window-tint", "Ceramic tint"],
  ["carbon-window-tint", "Carbon tint"],
  ["windshield-tint", "Windshield"],
  ["tint-removal", "Tint removal"],
];
const BUILDINGS: [string, string][] = [
  ["residential-window-tint", "Residential"],
  ["commercial-window-tint", "Commercial"],
  ["fleet-dealership", "Fleet & Dealers"],
];

export function buildNav(site: SiteContext, descriptions: Record<string, string | null>) {
  const has = (slug: string) => site.published.has(slug);
  const automotive: NavLink[] = AUTOMOTIVE.filter(([s]) => has(s)).map(([s, label]) => ({ label, href: `/${s}`, description: descriptions[s] ?? null }));
  const primary: NavLink[] = [
    ...BUILDINGS.filter(([s]) => has(s)).map(([s, label]) => ({ label, href: `/${s}` })),
    { label: "Films", href: "/films" },
    ...(site.flags.visualizer !== false ? [{ label: "Visualizer", href: "/visualizer" }] : []),
    { label: "Gallery", href: "/gallery" },
    { label: "Pricing", href: "/pricing" },
  ];
  const taken = new Set([...automotive, ...primary].map((l) => l.href));
  const secondary: NavLink[] = [
    { label: "Reviews", href: "/reviews" },
    { label: "FAQ", href: "/faq" },
    { label: "Contact", href: "/contact" },
    ...site.navPages.filter((p) => p.slug !== "home" && !taken.has(`/${p.slug}`)).map((p) => ({ label: p.navLabel || p.title, href: `/${p.slug}` })),
  ].filter((l, i, arr) => arr.findIndex((x) => x.href === l.href) === i);
  const accounts: NavLink[] = [
    { label: "Customer portal", href: "/portal/login" },
    ...(site.flags.partner_portal !== false ? [{ label: "Partner portal", href: "/partner/login" }] : []),
    { label: "Staff login", href: "/login" },
  ];
  return { automotive, primary, secondary, accounts };
}

export function AnnouncementBar({ site }: { site: SiteContext }) {
  const a = site.announcement;
  if (!a) return null;
  const href = a.linkUrl || null;
  return (
    <div className="border-b border-border bg-surface">
      <Container className="flex min-h-10 flex-wrap items-center justify-center gap-x-4 gap-y-1 py-2 text-center text-[13px] text-fg/85">
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className="size-1.5 rounded-full bg-brand" />
          {a.message}
        </span>
        {href ? (
          <Link href={href} className="inline-flex min-h-8 items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-fg underline decoration-brand underline-offset-4 hover:text-brand">
            {a.linkLabel || "Learn more"}
            <ArrowRight className="size-3.5" strokeWidth={2} aria-hidden />
          </Link>
        ) : null}
      </Container>
    </div>
  );
}

export function UtilityBar({ site, links }: { site: SiteContext; links: NavLink[] }) {
  const loc = site.locations[0];
  const status = loc ? openStatus(loc.hours, loc.timezone) : null;
  return (
    <div className="hidden border-b border-white/[0.06] bg-bg xl:block">
      <Container className="flex h-9 items-center justify-between text-xs text-muted">
        <p className="flex items-center gap-2">
          {status ? (
            <>
              <span aria-hidden className={cn("size-1.5 rounded-full", status.open ? "bg-success" : "bg-faint")} />
              <span className="text-fg/80">{loc!.name}</span>
              <span aria-hidden className="text-faint">/</span>
              <span>{status.label}</span>
              <span className="text-faint">({zoneLabel(loc!.timezone)})</span>
            </>
          ) : (
            <span>{site.company.tagline}</span>
          )}
        </p>
        <nav aria-label="Utility">
          <ul className="flex items-center gap-5">
            {links.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="uppercase tracking-[0.16em] hover:text-fg">
                  {l.label}
                </Link>
              </li>
            ))}
            <li>
              <Link href="/portal/login" className="uppercase tracking-[0.16em] text-fg/80 hover:text-fg">
                Customer portal
              </Link>
            </li>
          </ul>
        </nav>
      </Container>
    </div>
  );
}

export function SiteFooter({ site, nav }: { site: SiteContext; nav: ReturnType<typeof buildNav> }) {
  const c = site.company;
  const has = (slug: string) => site.published.has(slug);
  const services = [...nav.automotive, ...nav.primary.filter((l) => ["/residential-window-tint", "/commercial-window-tint", "/fleet-dealership"].includes(l.href))];
  const company: NavLink[] = [
    ...(has("about") ? [{ label: "About", href: "/about" }] : []),
    ...(has("warranty") ? [{ label: "Warranty", href: "/warranty" }] : []),
    { label: "Films", href: "/films" },
    ...(site.flags.visualizer !== false ? [{ label: "Visualizer", href: "/visualizer" }] : []),
    { label: "Gallery", href: "/gallery" },
    { label: "Pricing", href: "/pricing" },
    { label: "Reviews", href: "/reviews" },
    { label: "FAQ", href: "/faq" },
    { label: "Blog", href: "/blog" },
    { label: "Locations", href: "/locations" },
    { label: "Contact", href: "/contact" },
  ];
  const legal: NavLink[] = [
    ["privacy-policy", "Privacy policy"],
    ["terms-of-service", "Terms of service"],
    ["cancellation-refund-policy", "Cancellation & refunds"],
    ["accessibility", "Accessibility"],
  ]
    .filter(([s]) => has(s))
    .map(([s, label]) => ({ label, href: `/${s}` }));
  const social = Object.entries(c.social ?? {}).filter(([, v]) => v) as [string, string][];
  const socialLabel: Record<string, string> = { facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", x: "X" };

  return (
    <footer className="relative border-t border-border bg-[#070708]">
      <div aria-hidden className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand/50 to-transparent" />
      <Container className="py-16 sm:py-20">
        <div className="grid gap-12 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <Link href="/" aria-label={`${c.name} home`} className="inline-block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={c.logoUrl} alt={c.name} width={1024} height={336} loading="lazy" className="h-11 w-auto mix-blend-lighten" />
            </Link>
            {c.tagline ? <p className="mt-6 max-w-xs text-sm leading-relaxed text-muted">{c.tagline}</p> : null}
            <ul className="mt-6 space-y-1 text-sm">
              {site.phone ? (
                <li>
                  <PhoneLink href={site.phone.href} placement="footer" className="inline-flex min-h-11 items-center gap-3 text-fg hover:text-brand">
                    <Phone className="size-4 text-brand" strokeWidth={1.75} aria-hidden />
                    <span className="tabular">{site.phone.display}</span>
                  </PhoneLink>
                </li>
              ) : null}
              {c.email ? (
                <li>
                  <a href={`mailto:${c.email}`} className="inline-flex min-h-11 items-center gap-3 text-fg/85 hover:text-fg">
                    <Mail className="size-4 text-brand" strokeWidth={1.75} aria-hidden />
                    {c.email}
                  </a>
                </li>
              ) : null}
            </ul>
            {social.length ? (
              <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1">
                {social.map(([k, href]) => (
                  <li key={k}>
                    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-xs font-semibold uppercase tracking-[0.16em] text-muted hover:text-fg">
                      {socialLabel[k] ?? k}
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-10 sm:grid-cols-4 lg:col-span-8">
            <FooterColumn title="Services" links={services} />
            <FooterColumn title="Company" links={company} />
            <FooterColumn title="Legal" links={legal} />
            <FooterColumn title="Accounts" links={nav.accounts} />
          </div>
        </div>

        {site.locations.length ? (
          <div className="mt-16 grid gap-px overflow-hidden rounded-sm border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
            {site.locations.map((l) => {
              const addr = locationAddress(l);
              return (
                <div key={l.id} className="bg-[#0b0b0d] p-6">
                  <p className="font-display text-lg font-semibold uppercase tracking-[0.06em] text-fg">
                    <Link href={`/locations/${l.slug}`} className="hover:text-brand">
                      {l.name}
                    </Link>
                  </p>
                  {addr.full ? (
                    <p className="mt-3 flex gap-2.5 text-sm text-muted">
                      <MapPin className="mt-0.5 size-4 shrink-0 text-faint" strokeWidth={1.75} aria-hidden />
                      <span>
                        {addr.street}
                        {addr.street ? <br /> : null}
                        {addr.cityLine}
                      </span>
                    </p>
                  ) : null}
                  <dl className="mt-4 space-y-1 text-[13px]">
                    {compactHours(l.hours).map((h) => (
                      <div key={h.days} className="flex justify-between gap-4">
                        <dt className="text-faint">{h.days}</dt>
                        <dd className={cn("tabular", h.label === "Closed" ? "text-faint" : "text-fg/85")}>{h.label}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="mt-2 text-[11px] uppercase tracking-[0.16em] text-faint">Hours in {zoneLabel(l.timezone)}</p>
                </div>
              );
            })}
          </div>
        ) : null}

        <div className="mt-14 flex flex-col gap-4 border-t border-border pt-8 text-xs leading-relaxed text-faint sm:flex-row sm:items-start sm:justify-between">
          <p className="max-w-2xl">Visualizations are approximations. Window tint regulations vary — vehicle owners are responsible for compliance.</p>
          <p className="shrink-0">
            © {new Date().getFullYear()} {c.legalName || c.name}
          </p>
        </div>
      </Container>
    </footer>
  );
}

function FooterColumn({ title, links }: { title: string; links: NavLink[] }) {
  if (!links.length) return null;
  return (
    <div>
      <p className="mb-4 text-[11px] font-semibold uppercase tracking-[0.28em] text-faint">{title}</p>
      <ul className="space-y-0.5">
        {links.map((l) => (
          <li key={l.href}>
            <Link href={l.href} className="inline-flex min-h-11 items-center text-sm text-muted transition-colors hover:text-fg lg:min-h-9">
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
