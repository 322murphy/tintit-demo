import type { Metadata } from "next";
import { getSite } from "@/components/site/data";
import { Sections } from "@/components/site/sections";
import { JsonLd, localBusinessLd, organizationLd } from "@/components/site/json-ld";
import { heroImageOf, pageMetadata } from "@/components/site/seo";
import { Container, Cta, DisplayTitle } from "@/components/site/ui";
import { getCmsPage } from "@/lib/services/site";

export async function generateMetadata(): Promise<Metadata> {
  const site = await getSite();
  const page = await getCmsPage(site.db, site.org.id, "home");
  return pageMetadata(site, {
    title: page?.seoTitle || site.company.name,
    description: page?.seoDescription,
    path: "/",
    image: page?.ogImage || heroImageOf(page?.sections),
  });
}

export default async function HomePage() {
  const site = await getSite();
  const page = await getCmsPage(site.db, site.org.id, "home");
  const live = page && page.status === "published" ? page : null;

  return (
    <>
      <JsonLd data={[organizationLd(site), ...site.locations.map((l) => localBusinessLd(site, l))]} />
      {live ? (
        <Sections sections={live.sections} env={{ site, page: live, isHome: true }} />
      ) : (
        <section className="py-32">
          <Container>
            <DisplayTitle as="h1" title={site.company.name} className="text-6xl sm:text-8xl" />
            {site.company.tagline ? <p className="mt-6 max-w-xl text-lg text-muted">{site.company.tagline}</p> : null}
            <div className="mt-10">
              <Cta href="/quote" arrow>
                Get an instant quote
              </Cta>
            </div>
          </Container>
        </section>
      )}
    </>
  );
}
