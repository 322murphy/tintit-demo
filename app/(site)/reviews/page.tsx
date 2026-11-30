import type { Metadata } from "next";
import { MessageSquareQuote, Star } from "lucide-react";
import { getSite } from "@/components/site/data";
import { pageMetadata } from "@/components/site/seo";
import { JsonLd, breadcrumbLd } from "@/components/site/json-ld";
import { TestimonialList } from "@/components/site/sections";
import { Container, Cta, PageHero } from "@/components/site/ui";
import { listApprovedTestimonials } from "@/lib/services/site";

export async function generateMetadata(): Promise<Metadata> {
  const site = await getSite();
  return pageMetadata(site, { title: "Customer Reviews", description: `What customers say about ${site.company.name}.`, path: "/reviews" });
}

export default async function ReviewsPage() {
  const site = await getSite();
  const rows = await listApprovedTestimonials(site.db, site.org.id, 60);
  const reviewUrl = site.company.googleReviewUrl;
  const hasSamples = rows.some((r) => r.isSample);

  return (
    <>
      <JsonLd data={breadcrumbLd([{ name: "Home", path: "/" }, { name: "Reviews", path: "/reviews" }])} />
      <PageHero eyebrow="Reviews" title="What customers say" breadcrumbs={[{ label: "Home", href: "/" }, { label: "Reviews" }]} body="Feedback from customers we've worked with. We publish reviews as written and never filter by star rating." />
      <section className="py-12 sm:py-16">
        <Container>
          {hasSamples ? (
            <p role="note" className="mb-8 rounded-sm border border-warning/40 bg-warning-bg px-4 py-3 text-sm text-warning">
              Some testimonials below are labeled samples for layout preview. They will be replaced with verified customer reviews.
            </p>
          ) : null}
          {rows.length ? (
            <TestimonialList rows={rows} />
          ) : (
            <div className="flex flex-col items-center rounded-sm border border-dashed border-border-strong px-6 py-20 text-center">
              <MessageSquareQuote className="size-8 text-faint" strokeWidth={1.5} aria-hidden />
              <p className="mt-4 font-display text-2xl font-semibold uppercase text-fg">Reviews coming soon</p>
              <p className="mt-2 max-w-sm text-sm text-muted">We&apos;re collecting feedback from recent customers and will share it here as it comes in.</p>
            </div>
          )}
        </Container>
      </section>
      <section className="border-t border-border bg-[#0c0c0e] py-16 sm:py-20">
        <Container className="flex flex-col items-start justify-between gap-8 lg:flex-row lg:items-center">
          <div className="max-w-2xl">
            <h2 className="font-display text-4xl font-bold uppercase tracking-tight text-fg">Worked with us?</h2>
            <p className="mt-3 text-muted">Your honest feedback helps other drivers and homeowners — and tells us where to improve.</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            {reviewUrl ? (
              <Cta href={reviewUrl} target="_blank" rel="noopener noreferrer">
                <Star className="size-4" strokeWidth={1.75} aria-hidden /> Review us on Google
              </Cta>
            ) : null}
            <Cta href="/portal/feedback" variant={reviewUrl ? "secondary" : "primary"}>
              Share feedback in your portal
            </Cta>
          </div>
        </Container>
      </section>
    </>
  );
}
