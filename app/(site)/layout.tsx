import type { Metadata } from "next";
import { DemoRibbon } from "@/components/demo-ribbon";
import { getSite } from "@/components/site/data";
import { AnnouncementBar, SiteFooter, UtilityBar, buildNav } from "@/components/site/chrome";
import { SiteHeader } from "@/components/site/header";
import { MobileActionBar } from "@/components/site/mobile-action-bar";
import { Analytics } from "@/components/site/analytics";
import { Assistant } from "@/components/site/assistant";
import { listWebsiteServices } from "@/lib/services/site";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const site = await getSite();
  const c = site.company;
  return {
    title: { default: c.name, template: `%s | ${c.name}` },
    description: c.tagline || undefined,
    applicationName: c.name,
    openGraph: { siteName: c.name, type: "website", locale: site.settings.regional.locale.replace("-", "_") },
    twitter: { card: "summary_large_image" },
    verification: site.settings.analytics.searchConsoleVerification ? { google: site.settings.analytics.searchConsoleVerification } : undefined,
  };
}

/** Readable ink for whatever brand color is configured. */
function inkFor(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.35 ? "#0a0a0b" : "#ffffff";
}

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const site = await getSite();
  const services = await listWebsiteServices(site.db, site.org.id);
  const descriptions = Object.fromEntries(services.flatMap((g) => g.services.map((s) => [s.slug, s.shortDescription])));
  const nav = buildNav(site, descriptions);
  const brand = site.settings.branding.primary;
  const analytics = site.settings.analytics;
  const assistantOn = site.flags.public_assistant === true && site.settings.ai.publicEnabled;

  return (
    <div className="dark theme-site min-h-screen bg-bg text-fg" style={{ "--brand": brand, "--brand-ink": inkFor(brand) } as React.CSSProperties}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-sm focus:bg-brand focus:px-4 focus:py-3 focus:text-sm focus:font-semibold focus:text-brand-ink"
      >
        Skip to content
      </a>
      <DemoRibbon variant="site" />
      <AnnouncementBar site={site} />
      <UtilityBar site={site} links={nav.secondary} />
      <SiteHeader
        logoUrl={site.company.logoUrl}
        companyName={site.company.name}
        phone={site.phone}
        automotive={nav.automotive}
        primary={nav.primary}
        secondary={nav.secondary}
        accounts={nav.accounts}
      />
      <main id="main" tabIndex={-1} className="outline-none">
        {children}
      </main>
      <SiteFooter site={site} nav={nav} />
      <MobileActionBar phone={site.phone} />
      <Analytics gaId={analytics.gaMeasurementId || process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || ""} gtmId={analytics.gtmId || process.env.NEXT_PUBLIC_GTM_ID || ""} requireConsent={analytics.requireConsent} />
      {assistantOn ? <Assistant companyName={site.company.name} /> : null}
    </div>
  );
}
