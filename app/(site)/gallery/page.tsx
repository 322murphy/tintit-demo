import type { Metadata } from "next";
import Link from "next/link";
import { ImageOff } from "lucide-react";
import { getSite } from "@/components/site/data";
import { pageMetadata } from "@/components/site/seo";
import { JsonLd, breadcrumbLd } from "@/components/site/json-ld";
import { GalleryGrid } from "@/components/site/sections";
import { Container, Cta, PageHero } from "@/components/site/ui";
import { listGallery } from "@/lib/services/site";
import { cn } from "@/lib/utils";

const CATEGORIES = [
  { key: "", label: "All work" },
  { key: "automotive", label: "Automotive" },
  { key: "residential", label: "Residential" },
  { key: "commercial", label: "Commercial" },
];

export async function generateMetadata({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  const site = await getSite();
  const sp = await searchParams;
  const cat = CATEGORIES.find((c) => c.key && c.key === sp.category);
  return pageMetadata(site, {
    title: cat ? `${cat.label} Window Tint Gallery` : "Window Tint Gallery",
    description: "Recent automotive, residential and commercial window film installations.",
    path: cat ? `/gallery?category=${cat.key}` : "/gallery",
  });
}

export default async function GalleryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const site = await getSite();
  const sp = await searchParams;
  const category = CATEGORIES.find((c) => c.key && c.key === sp.category)?.key ?? "";
  const rows = await listGallery(site.db, site.org.id, category || null);

  return (
    <>
      <JsonLd data={breadcrumbLd([{ name: "Home", path: "/" }, { name: "Gallery", path: "/gallery" }])} />
      <PageHero eyebrow="Gallery" title="Recent work" breadcrumbs={[{ label: "Home", href: "/" }, { label: "Gallery" }]} body="Clean edges, careful prep and film matched to the job — across cars, homes and storefronts." />
      <section className="py-12 sm:py-16">
        <Container>
          <nav aria-label="Gallery categories" className="mb-10 flex flex-wrap gap-2">
            {CATEGORIES.map((c) => {
              const active = c.key === category;
              return (
                <Link
                  key={c.key || "all"}
                  href={c.key ? `/gallery?category=${c.key}` : "/gallery"}
                  aria-current={active ? "page" : undefined}
                  scroll={false}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-sm border px-4 font-display text-[15px] font-semibold uppercase tracking-[0.1em] transition-colors",
                    active ? "border-brand bg-brand/10 text-fg" : "border-white/10 text-fg/65 hover:border-white/30 hover:text-fg",
                  )}
                >
                  {c.label}
                </Link>
              );
            })}
          </nav>
          {rows.length ? (
            <GalleryGrid rows={rows} feature={rows.length > 4} />
          ) : (
            <div className="flex flex-col items-center rounded-sm border border-dashed border-border-strong px-6 py-20 text-center">
              <ImageOff className="size-8 text-faint" strokeWidth={1.5} aria-hidden />
              <p className="mt-4 font-display text-2xl font-semibold uppercase text-fg">No photos here yet</p>
              <p className="mt-2 max-w-sm text-sm text-muted">We&apos;re adding new installations regularly. Check another category or start a quote.</p>
              <div className="mt-6">
                <Cta href="/quote" arrow>
                  Get an instant quote
                </Cta>
              </div>
            </div>
          )}
          {rows.some((r) => r.isSample) ? <p className="mt-6 text-xs text-faint">Images marked &ldquo;Sample image&rdquo; are placeholders and do not show completed customer work.</p> : null}
        </Container>
      </section>
    </>
  );
}
