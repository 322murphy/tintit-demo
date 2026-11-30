import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { Eye } from "lucide-react";
import { getCtx, can } from "@/lib/auth/session";
import { formatInTz } from "@/lib/dates";
import { getCmsPage, resolveRedirect, serviceBySlug, type CmsPage } from "@/lib/services/site";
import { getSite, siteUrl, type SiteContext } from "@/components/site/data";
import { Sections } from "@/components/site/sections";
import { JsonLd, breadcrumbLd } from "@/components/site/json-ld";
import { heroImageOf, pageMetadata } from "@/components/site/seo";
import { Breadcrumbs, Container, PageHero } from "@/components/site/ui";

type Params = Promise<{ slug: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

const KIND_EYEBROW: Record<string, string> = { service: "Services", legal: "Legal", location: "Locations", service_area: "Service area" };

async function canPreview() {
  const ctx = await getCtx();
  return Boolean(ctx && ctx.kind === "staff" && can(ctx, "cms.view"));
}

/** Published page, or the draft for staff previews. Disabled services never render. */
async function loadPage(site: SiteContext, slug: string, wantsPreview: boolean): Promise<{ page: CmsPage; preview: boolean } | null> {
  if (slug === "home") return null;
  const page = await getCmsPage(site.db, site.org.id, slug);
  if (!page) return null;
  const preview = wantsPreview && (await canPreview());
  if (page.status !== "published" && !preview) return null;
  if (page.kind === "service") {
    const svc = await serviceBySlug(site.db, site.org.id, slug);
    if (svc && !svc.isEnabled && !preview) return null;
  }
  return { page, preview };
}

export async function generateMetadata({ params, searchParams }: { params: Params; searchParams: Search }): Promise<Metadata> {
  const { slug } = await params;
  const sp = await searchParams;
  const site = await getSite();
  const found = await loadPage(site, slug, sp.preview === "1");
  if (!found) return { title: "Page not found", robots: { index: false } };
  const { page, preview } = found;
  const sections = preview ? (page.draftSections ?? page.sections) : page.sections;
  return pageMetadata(site, {
    title: page.seoTitle || page.title,
    description: page.seoDescription,
    path: `/${page.slug}`,
    image: page.ogImage || heroImageOf(sections),
    noindex: preview || page.status !== "published",
  });
}

export default async function CmsPageRoute({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { slug } = await params;
  const sp = await searchParams;
  if (slug === "home") permanentRedirect("/");
  const site = await getSite();
  const found = await loadPage(site, slug, sp.preview === "1");

  if (!found) {
    const r = await resolveRedirect(site.db, site.org.id, `/${slug}`);
    if (r) {
      if (r.statusCode === 301 || r.statusCode === 308) permanentRedirect(r.toPath);
      redirect(r.toPath);
    }
    notFound();
  }

  const { page, preview } = found;
  const sections = preview ? (page.draftSections ?? page.sections) : page.sections;
  const firstIsHero = sections[0]?.type === "hero";
  const crumbs = [
    { label: "Home", href: "/" },
    { label: page.title },
  ];
  const tz = site.settings.regional.timezone;

  const serviceLd =
    page.kind === "service"
      ? {
          "@context": "https://schema.org",
          "@type": "Service",
          name: page.title,
          serviceType: page.title,
          description: page.seoDescription ?? undefined,
          url: siteUrl(`/${page.slug}`),
          provider: { "@id": siteUrl("/#organization"), "@type": "Organization", name: site.company.name },
          areaServed: Array.from(new Set(site.locations.map((l) => [l.city, l.state].filter(Boolean).join(", ")).filter(Boolean))).map((name) => ({ "@type": "City", name })),
        }
      : null;

  return (
    <>
      <JsonLd data={[breadcrumbLd([{ name: "Home", path: "/" }, { name: page.title, path: `/${page.slug}` }]), ...(serviceLd ? [serviceLd] : [])]} />
      {preview ? (
        <div className="border-b border-info/30 bg-info-bg">
          <Container className="flex min-h-11 flex-wrap items-center justify-between gap-3 py-2 text-sm text-info">
            <span className="inline-flex items-center gap-2">
              <Eye className="size-4" aria-hidden /> Preview — {page.draftSections ? "showing unpublished draft" : "no draft changes"} · status: {page.status}
            </span>
            <Link href={`/${page.slug}`} className="font-semibold underline underline-offset-2">
              Exit preview
            </Link>
          </Container>
        </div>
      ) : null}
      {firstIsHero ? (
        <div className="border-b border-white/[0.06] bg-bg">
          <Container className="py-3">
            <Breadcrumbs items={crumbs} />
          </Container>
        </div>
      ) : (
        <PageHero
          eyebrow={KIND_EYEBROW[page.kind]}
          title={page.title}
          breadcrumbs={crumbs}
          body={page.kind === "legal" ? <span className="text-sm">Last updated {formatInTz(page.publishedAt ?? page.updatedAt, tz, "date")}</span> : page.seoDescription && page.seoDescription !== page.title ? page.seoDescription : undefined}
        />
      )}
      <Sections sections={sections} env={{ site, page: { slug: page.slug, title: page.title, kind: page.kind, requiresLegalReview: page.requiresLegalReview } }} />
    </>
  );
}
