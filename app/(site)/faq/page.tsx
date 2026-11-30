import type { Metadata } from "next";
import { getSite } from "@/components/site/data";
import { pageMetadata } from "@/components/site/seo";
import { JsonLd, breadcrumbLd, faqLd } from "@/components/site/json-ld";
import { FaqList } from "@/components/site/sections";
import { Container, Cta, PageHero } from "@/components/site/ui";
import { listPublishedFaqs } from "@/lib/services/site";
import { titleCase } from "@/lib/utils";

export async function generateMetadata(): Promise<Metadata> {
  const site = await getSite();
  return pageMetadata(site, { title: "Window Tint FAQ", description: "Answers about appointments, film types, shade, care and window film for homes and businesses.", path: "/faq" });
}

const CATEGORY_LABEL: Record<string, string> = { general: "Appointments & booking", films: "Films & shades", legal: "Tint rules", care: "Aftercare", residential: "Residential", commercial: "Commercial" };

export default async function FaqPage() {
  const site = await getSite();
  const rows = await listPublishedFaqs(site.db, site.org.id);
  const groups: { key: string; items: typeof rows }[] = [];
  for (const f of rows) {
    const g = groups.find((x) => x.key === f.category);
    if (g) g.items.push(f);
    else groups.push({ key: f.category, items: [f] });
  }

  return (
    <>
      <JsonLd data={[breadcrumbLd([{ name: "Home", path: "/" }, { name: "FAQ", path: "/faq" }]), ...(rows.length ? [faqLd(rows)] : [])]} />
      <PageHero eyebrow="FAQ" title="Questions, answered" breadcrumbs={[{ label: "Home", href: "/" }, { label: "FAQ" }]} body="Straight answers about appointments, film, shade and care. Can't find yours? Ask us directly." />
      <section className="py-12 sm:py-16">
        <Container className="grid gap-12 lg:grid-cols-12">
          {groups.length > 1 ? (
            <nav aria-label="FAQ categories" className="lg:col-span-3">
              <ul className="sticky top-28 flex flex-wrap gap-2 lg:flex-col lg:gap-0 lg:border-l lg:border-border">
                {groups.map((g) => (
                  <li key={g.key}>
                    <a href={`#faq-${g.key}`} className="inline-flex min-h-11 items-center rounded-sm border border-white/10 px-3 text-sm text-fg/75 hover:text-fg lg:-ml-px lg:rounded-none lg:border-0 lg:border-l lg:border-transparent lg:pl-5 lg:hover:border-brand">
                      {CATEGORY_LABEL[g.key] ?? titleCase(g.key)}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
          <div className={groups.length > 1 ? "space-y-16 lg:col-span-9" : "space-y-16 lg:col-span-12"}>
            {groups.length ? (
              groups.map((g) => (
                <section key={g.key} id={`faq-${g.key}`} aria-labelledby={`faq-h-${g.key}`} className="scroll-mt-28">
                  <h2 id={`faq-h-${g.key}`} className="mb-4 font-display text-3xl font-bold uppercase tracking-tight text-fg">
                    {CATEGORY_LABEL[g.key] ?? titleCase(g.key)}
                  </h2>
                  <FaqList rows={g.items} />
                </section>
              ))
            ) : (
              <p className="rounded-sm border border-dashed border-border-strong p-10 text-center text-muted">No questions published yet.</p>
            )}
          </div>
        </Container>
      </section>
      <section className="border-t border-border bg-[#0c0c0e] py-16">
        <Container className="flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
          <h2 className="font-display text-3xl font-bold uppercase tracking-tight text-fg">Still have a question?</h2>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Cta href="/contact" variant="secondary">
              Contact us
            </Cta>
            <Cta href="/quote" arrow>
              Get an instant quote
            </Cta>
          </div>
        </Container>
      </section>
    </>
  );
}
