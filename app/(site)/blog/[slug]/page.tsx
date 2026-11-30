import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getSite, siteUrl } from "@/components/site/data";
import { pageMetadata } from "@/components/site/seo";
import { JsonLd, breadcrumbLd } from "@/components/site/json-ld";
import { Markdown } from "@/components/site/markdown";
import { Breadcrumbs, Container, Cta, SampleTag, TextLink } from "@/components/site/ui";
import { getPublishedPost, listPublishedPosts } from "@/lib/services/site";
import { formatInTz } from "@/lib/dates";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const site = await getSite();
  const post = await getPublishedPost(site.db, site.org.id, slug);
  if (!post) return { title: "Article not found", robots: { index: false } };
  const meta = pageMetadata(site, { title: post.seoTitle || post.title, description: post.seoDescription || post.excerpt, path: `/blog/${post.slug}`, image: post.coverImage });
  return { ...meta, openGraph: { ...meta.openGraph, type: "article", publishedTime: post.publishedAt?.toISOString(), modifiedTime: post.updatedAt.toISOString() } };
}

export default async function BlogPost({ params }: { params: Params }) {
  const { slug } = await params;
  const site = await getSite();
  const post = await getPublishedPost(site.db, site.org.id, slug);
  if (!post) notFound();
  const tz = site.settings.regional.timezone;
  const more = (await listPublishedPosts(site.db, site.org.id)).filter((p) => p.id !== post.id).slice(0, 2);

  const article = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: post.title,
    description: post.excerpt ?? undefined,
    datePublished: post.publishedAt?.toISOString(),
    dateModified: post.updatedAt.toISOString(),
    author: post.authorName ? { "@type": "Organization", name: post.authorName } : { "@type": "Organization", name: site.company.name },
    publisher: { "@type": "Organization", name: site.company.name, logo: { "@type": "ImageObject", url: siteUrl(site.company.logoUrl) } },
    mainEntityOfPage: siteUrl(`/blog/${post.slug}`),
    image: post.coverImage ? siteUrl(post.coverImage) : undefined,
  };

  return (
    <>
      <JsonLd data={[breadcrumbLd([{ name: "Home", path: "/" }, { name: "Blog", path: "/blog" }, { name: post.title, path: `/blog/${post.slug}` }]), article]} />
      <article>
        <header className="border-b border-border">
          <Container className="max-w-4xl pb-12 pt-12 sm:pb-16 sm:pt-16">
            <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Blog", href: "/blog" }, { label: post.title }]} className="mb-10" />
            <div className="animate-rise">
              <div className="mb-6 flex flex-wrap items-center gap-3 text-xs uppercase tracking-[0.16em] text-faint">
                <time dateTime={post.publishedAt?.toISOString()}>{formatInTz(post.publishedAt, tz, "date")}</time>
                {post.authorName ? (
                  <>
                    <span aria-hidden>/</span>
                    <span>{post.authorName}</span>
                  </>
                ) : null}
                {post.isSample ? <SampleTag>Sample article</SampleTag> : null}
              </div>
              <h1 className="font-display text-[2.75rem] font-bold uppercase leading-[0.92] tracking-tight text-balance text-fg sm:text-6xl">{post.title}</h1>
              {post.excerpt ? <p className="mt-6 text-lg leading-relaxed text-fg/75 sm:text-xl">{post.excerpt}</p> : null}
            </div>
          </Container>
        </header>
        {post.coverImage ? (
          <Container className="max-w-5xl pt-10">
            <img src={post.coverImage} alt="" width={1600} height={900} className="aspect-[16/9] w-full rounded-sm object-cover" />
          </Container>
        ) : null}
        <Container className="max-w-3xl py-12 sm:py-16">
          <Markdown source={post.body} />
        </Container>
      </article>
      <section className="border-t border-border bg-[#0c0c0e] py-14 sm:py-16">
        <Container className="max-w-5xl">
          <div className="flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
            <div>
              <h2 className="font-display text-3xl font-bold uppercase tracking-tight text-fg">See your price</h2>
              <p className="mt-2 text-muted">Pick your vehicle, windows and film — your quote appears instantly.</p>
            </div>
            <Cta href="/quote" arrow>
              Get an instant quote
            </Cta>
          </div>
          {more.length ? (
            <div className="mt-12 grid gap-6 border-t border-border pt-10 sm:grid-cols-2">
              {more.map((p) => (
                <div key={p.id}>
                  <p className="text-xs uppercase tracking-[0.16em] text-faint">More reading</p>
                  <p className="mt-2 font-display text-2xl font-semibold uppercase leading-tight text-fg">{p.title}</p>
                  <TextLink href={`/blog/${p.slug}`} className="mt-2">
                    Read article
                  </TextLink>
                </div>
              ))}
            </div>
          ) : null}
        </Container>
      </section>
    </>
  );
}
