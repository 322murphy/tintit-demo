import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, Newspaper } from "lucide-react";
import { getSite } from "@/components/site/data";
import { pageMetadata } from "@/components/site/seo";
import { JsonLd, breadcrumbLd } from "@/components/site/json-ld";
import { Container, PageHero, SampleTag } from "@/components/site/ui";
import { listPublishedPosts } from "@/lib/services/site";
import { formatInTz } from "@/lib/dates";

export async function generateMetadata(): Promise<Metadata> {
  const site = await getSite();
  return pageMetadata(site, { title: "Window Tint Guides & News", description: "Guides on film technology, shade, aftercare and getting the most from window film.", path: "/blog" });
}

export default async function BlogIndex() {
  const site = await getSite();
  const posts = await listPublishedPosts(site.db, site.org.id);
  const tz = site.settings.regional.timezone;

  return (
    <>
      <JsonLd data={breadcrumbLd([{ name: "Home", path: "/" }, { name: "Blog", path: "/blog" }])} />
      <PageHero eyebrow="Journal" title="Guides & know-how" breadcrumbs={[{ label: "Home", href: "/" }, { label: "Blog" }]} body="Practical guides on film technology, shade and aftercare — written to help you choose with confidence." />
      <section className="py-12 sm:py-16">
        <Container>
          {posts.length ? (
            <ul className="divide-y divide-border border-y border-border">
              {posts.map((p, i) => (
                <li key={p.id}>
                  <Link href={`/blog/${p.slug}`} className="group grid gap-4 py-8 sm:grid-cols-12 sm:gap-8 sm:py-10">
                    <div className="flex items-start gap-4 sm:col-span-3">
                      <span className="tabular font-display text-sm font-semibold text-brand">{String(i + 1).padStart(2, "0")}</span>
                      <div className="text-xs uppercase tracking-[0.16em] text-faint">
                        <time dateTime={p.publishedAt?.toISOString()}>{formatInTz(p.publishedAt, tz, "date")}</time>
                        {p.isSample ? (
                          <div className="mt-2">
                            <SampleTag>Sample article</SampleTag>
                          </div>
                        ) : null}
                      </div>
                    </div>
                    <div className="sm:col-span-8">
                      <h2 className="font-display text-3xl font-bold uppercase leading-none tracking-tight text-fg transition-colors group-hover:text-brand sm:text-4xl">{p.title}</h2>
                      {p.excerpt ? <p className="mt-3 max-w-2xl text-muted">{p.excerpt}</p> : null}
                      {p.tags.length ? (
                        <ul className="mt-4 flex flex-wrap gap-2">
                          {p.tags.map((t) => (
                            <li key={t} className="rounded-sm border border-white/10 px-2 py-0.5 text-xs text-fg/70">
                              {t}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                    <div className="hidden justify-end sm:col-span-1 sm:flex">
                      <ArrowUpRight className="size-6 text-faint transition-colors group-hover:text-brand" strokeWidth={1.5} aria-hidden />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex flex-col items-center rounded-sm border border-dashed border-border-strong px-6 py-20 text-center">
              <Newspaper className="size-8 text-faint" strokeWidth={1.5} aria-hidden />
              <p className="mt-4 font-display text-2xl font-semibold uppercase text-fg">No articles yet</p>
              <p className="mt-2 text-sm text-muted">New guides will appear here.</p>
            </div>
          )}
        </Container>
      </section>
    </>
  );
}
