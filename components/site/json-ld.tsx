import type { SiteContext } from "./data";
import { siteUrl } from "./data";
import { WEEKDAY_NAMES, locationAddress, type SiteLocation } from "@/lib/services/site";

/** Structured data. JSON is serialized with "<" escaped so it can never close the script tag. */
export function JsonLd({ data }: { data: Record<string, unknown> | Record<string, unknown>[] }) {
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}

function compact<T extends Record<string, unknown>>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0))) as T;
}

export function breadcrumbLd(items: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: siteUrl(it.path) })),
  };
}

export function organizationLd(site: SiteContext) {
  const c = site.company;
  const social = Object.values(c.social ?? {}).filter(Boolean);
  return compact({
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": siteUrl("/#organization"),
    name: c.name,
    legalName: c.legalName || undefined,
    url: siteUrl("/"),
    logo: c.logoUrl ? siteUrl(c.logoUrl) : undefined,
    telephone: c.phone || undefined,
    email: c.email || undefined,
    sameAs: social.length ? social : undefined,
  });
}

export function localBusinessLd(site: SiteContext, l: SiteLocation) {
  const addr = locationAddress(l);
  const hours = Object.entries(l.hours ?? {})
    .filter(([, v]) => v)
    .map(([d, v]) => ({ "@type": "OpeningHoursSpecification", dayOfWeek: `https://schema.org/${WEEKDAY_NAMES[Number(d)]}`, opens: v!.open, closes: v!.close }));
  return compact({
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    "@id": siteUrl(`/locations/${l.slug}#business`),
    name: `${site.company.name} — ${l.name}`,
    url: siteUrl(`/locations/${l.slug}`),
    image: siteUrl("/media/hero-car.jpg"),
    telephone: l.phone || site.company.phone || undefined,
    email: l.email || undefined,
    parentOrganization: { "@id": siteUrl("/#organization") },
    address: addr.full
      ? compact({ "@type": "PostalAddress", streetAddress: addr.street || undefined, addressLocality: l.city || undefined, addressRegion: l.state || undefined, postalCode: l.postalCode || undefined, addressCountry: l.country || undefined })
      : undefined,
    geo: l.latitude != null && l.longitude != null ? { "@type": "GeoCoordinates", latitude: l.latitude, longitude: l.longitude } : undefined,
    openingHoursSpecification: hours.length ? hours : undefined,
  });
}

export function faqLd(items: { question: string; answer: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((f) => ({ "@type": "Question", name: f.question, acceptedAnswer: { "@type": "Answer", text: f.answer } })),
  };
}
