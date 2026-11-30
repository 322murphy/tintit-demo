import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import { getSite } from "@/components/site/data";
import { pageMetadata } from "@/components/site/seo";
import { JsonLd, breadcrumbLd, localBusinessLd } from "@/components/site/json-ld";
import { LocationCard } from "@/components/site/sections";
import { Container, Cta, PageHero, SectionHeader } from "@/components/site/ui";
import { listPublishedServiceAreas, listWebsiteServices, locationAddress } from "@/lib/services/site";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const site = await getSite();
  const l = site.locations.find((x) => x.slug === slug);
  if (!l) return { title: "Location not found", robots: { index: false } };
  const city = [l.city, l.state].filter(Boolean).join(", ");
  return pageMetadata(site, {
    title: `${site.company.name} ${l.name}${city ? ` — Window Tint in ${city}` : ""}`,
    description: l.description || `Hours, directions and contact details for ${site.company.name} ${l.name}.`,
    path: `/locations/${l.slug}`,
  });
}

export default async function LocationPage({ params }: { params: Params }) {
  const { slug } = await params;
  const site = await getSite();
  const l = site.locations.find((x) => x.slug === slug);
  if (!l) notFound();
  const areas = (await listPublishedServiceAreas(site.db, site.org.id)).filter((a) => a.locationId === l.id);
  const groups = await listWebsiteServices(site.db, site.org.id);
  const offered = l.serviceKeys.length ? groups.map((g) => ({ ...g, services: g.services.filter((s) => l.serviceKeys.includes(s.slug)) })).filter((g) => g.services.length) : groups;
  const addr = locationAddress(l);

  return (
    <>
      <JsonLd data={[breadcrumbLd([{ name: "Home", path: "/" }, { name: "Locations", path: "/locations" }, { name: l.name, path: `/locations/${l.slug}` }]), localBusinessLd(site, l)]} />
      <PageHero
        eyebrow={[l.city, l.state].filter(Boolean).join(", ") || "Location"}
        title={l.name}
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "Locations", href: "/locations" }, { label: l.name }]}
        body={l.description || addr.full || undefined}
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <Cta href="/quote" arrow>
            Get an instant quote
          </Cta>
          <Cta href="/book" variant="secondary">
            Book at {l.name}
          </Cta>
        </div>
      </PageHero>
      <section className="py-12 sm:py-16">
        <Container>
          <div className="overflow-hidden border border-border">
            <LocationCard l={l} site={site} embed headingLevel={2} />
          </div>
        </Container>
      </section>
      {offered.length ? (
        <section className="border-t border-border py-16 sm:py-20">
          <Container>
            <SectionHeader eyebrow="Services" title={`Available at ${l.name}`} />
            <div className="grid gap-10 md:grid-cols-2 lg:grid-cols-4">
              {offered.map((g) => (
                <div key={g.key}>
                  <h3 className="mb-3 border-b border-border pb-3 font-display text-xl font-semibold uppercase tracking-[0.04em] text-fg">{g.name}</h3>
                  <ul className="space-y-1">
                    {g.services.map((s) => (
                      <li key={s.id}>
                        {s.href ? (
                          <Link href={s.href} className="group inline-flex min-h-11 items-center gap-2 text-sm text-muted hover:text-fg">
                            {s.name}
                            <ArrowUpRight className="size-3.5 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                          </Link>
                        ) : (
                          <span className="inline-flex min-h-11 items-center text-sm text-muted">{s.name}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </Container>
        </section>
      ) : null}
      {areas.length ? (
        <section className="border-t border-border py-16">
          <Container>
            <h2 className="mb-4 text-[11px] font-semibold uppercase tracking-[0.24em] text-faint">Areas served from this location</h2>
            <ul className="flex flex-wrap gap-2">
              {areas.map((a) => (
                <li key={a.id}>
                  <Link href={`/service-areas/${a.slug}`} className="inline-flex min-h-11 items-center rounded-sm border border-white/10 px-4 text-sm text-fg/85 hover:border-white/40">
                    {a.name}
                  </Link>
                </li>
              ))}
            </ul>
          </Container>
        </section>
      ) : null}
    </>
  );
}
