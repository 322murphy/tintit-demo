import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getSite } from "@/components/site/data";
import { pageMetadata } from "@/components/site/seo";
import { JsonLd, breadcrumbLd } from "@/components/site/json-ld";
import { LocationCard } from "@/components/site/sections";
import { Markdown } from "@/components/site/markdown";
import { Container, Cta, PageHero, SectionHeader, TextLink } from "@/components/site/ui";
import { getPublishedServiceArea, listWebsiteServices } from "@/lib/services/site";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const site = await getSite();
  const area = await getPublishedServiceArea(site.db, site.org.id, slug);
  if (!area) return { title: "Not found", robots: { index: false } };
  return pageMetadata(site, { title: `Window Tint in ${area.name}`, description: area.description?.slice(0, 160) || `${site.company.name} serves ${area.name}.`, path: `/service-areas/${area.slug}` });
}

export default async function ServiceAreaPage({ params }: { params: Params }) {
  const { slug } = await params;
  const site = await getSite();
  const area = await getPublishedServiceArea(site.db, site.org.id, slug);
  if (!area) notFound();
  const loc = site.locations.find((l) => l.id === area.locationId) ?? null;
  const groups = await listWebsiteServices(site.db, site.org.id);

  return (
    <>
      <JsonLd
        data={[
          breadcrumbLd([{ name: "Home", path: "/" }, { name: area.name, path: `/service-areas/${area.slug}` }]),
          { "@context": "https://schema.org", "@type": "Service", name: `Window tint in ${area.name}`, areaServed: { "@type": "City", name: area.name }, provider: { "@type": "Organization", name: site.company.name } },
        ]}
      />
      <PageHero eyebrow="Service area" title={`Window tint in ${area.name}`} highlight={area.name} breadcrumbs={[{ label: "Home", href: "/" }, { label: area.name }]}>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Cta href="/quote" arrow>
            Get an instant quote
          </Cta>
          <Cta href="/contact" variant="secondary">
            Ask a question
          </Cta>
        </div>
      </PageHero>
      {area.description ? (
        <section className="py-14 sm:py-20">
          <Container className="max-w-3xl">
            <Markdown source={area.description} />
          </Container>
        </section>
      ) : null}
      {groups.length ? (
        <section className="border-t border-border py-16">
          <Container>
            <SectionHeader eyebrow="Services" title={`What we tint in ${area.name}`} />
            <ul className="grid gap-x-10 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
              {groups.flatMap((g) => g.services).map((s) => (
                <li key={s.id} className="border-b border-border py-3">
                  {s.href ? <TextLink href={s.href}>{s.name}</TextLink> : <span className="text-sm uppercase tracking-[0.14em] text-fg/85">{s.name}</span>}
                </li>
              ))}
            </ul>
          </Container>
        </section>
      ) : null}
      {loc ? (
        <section className="border-t border-border py-16">
          <Container>
            <SectionHeader eyebrow="Nearest studio" title={loc.name} />
            <div className="overflow-hidden border border-border">
              <LocationCard l={loc} site={site} />
            </div>
          </Container>
        </section>
      ) : null}
    </>
  );
}
