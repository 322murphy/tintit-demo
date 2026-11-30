import type { Metadata } from "next";
import { MapPinOff } from "lucide-react";
import { getSite } from "@/components/site/data";
import { pageMetadata } from "@/components/site/seo";
import { JsonLd, breadcrumbLd, localBusinessLd } from "@/components/site/json-ld";
import { LocationCard } from "@/components/site/sections";
import { Container, PageHero } from "@/components/site/ui";

export async function generateMetadata(): Promise<Metadata> {
  const site = await getSite();
  return pageMetadata(site, { title: "Locations & Hours", description: `Addresses, phone numbers and opening hours for every ${site.company.name} location.`, path: "/locations" });
}

export default async function LocationsPage() {
  const site = await getSite();
  return (
    <>
      <JsonLd data={[breadcrumbLd([{ name: "Home", path: "/" }, { name: "Locations", path: "/locations" }]), ...site.locations.map((l) => localBusinessLd(site, l))]} />
      <PageHero eyebrow="Visit" title="Locations & hours" breadcrumbs={[{ label: "Home", href: "/" }, { label: "Locations" }]} body={site.company.serviceAreaSummary || undefined} />
      <section className="py-12 sm:py-16">
        <Container>
          {site.locations.length ? (
            <div className="grid gap-px overflow-hidden border border-border bg-border lg:grid-cols-2">
              {site.locations.map((l) => (
                <LocationCard key={l.id} l={l} site={site} embed headingLevel={2} />
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center rounded-sm border border-dashed border-border-strong px-6 py-20 text-center">
              <MapPinOff className="size-8 text-faint" strokeWidth={1.5} aria-hidden />
              <p className="mt-4 font-display text-2xl font-semibold uppercase text-fg">No locations listed</p>
            </div>
          )}
        </Container>
      </section>
    </>
  );
}
