import type { Metadata } from "next";
import { BadgeCheck, FileText } from "lucide-react";
import { getSite } from "@/components/site/data";
import { pageMetadata } from "@/components/site/seo";
import { JsonLd, breadcrumbLd } from "@/components/site/json-ld";
import { FilmSpecColumns } from "@/components/site/sections";
import { Tabs } from "@/components/site/tabs";
import { Container, Cta, Eyebrow, PageHero, SectionHeader, TextLink } from "@/components/site/ui";
import { FILM_TECHNOLOGY_LABELS, FILM_TECHNOLOGY_NOTES } from "@/lib/catalog/coverage";
import { getPublishedPost, listPublicFilms } from "@/lib/services/site";
import { cn } from "@/lib/utils";

export async function generateMetadata(): Promise<Metadata> {
  const site = await getSite();
  return pageMetadata(site, {
    title: "Window Film Comparison",
    description: "Compare carbon, ceramic and IR ceramic automotive films plus architectural films for homes and businesses. Learn how VLT differs from heat rejection.",
    path: "/films",
  });
}

const SCALE = [5, 15, 20, 35, 50, 70];

export default async function FilmsPage() {
  const site = await getSite();
  const automotive = await listPublicFilms(site.db, site.org.id, "automotive");
  const architectural = await listPublicFilms(site.db, site.org.id, "architectural");
  const technologies = Array.from(new Set([...automotive, ...architectural].map((f) => f.technology))).filter((t) => FILM_TECHNOLOGY_NOTES[t]);
  const vltPost = await getPublishedPost(site.db, site.org.id, "vlt-vs-heat-rejection");
  const tiers = automotive.filter((f) => f.tier);

  const empty = (what: string) => <p className="rounded-sm border border-dashed border-border-strong p-8 text-center text-muted">No {what} films are listed yet.</p>;

  return (
    <>
      <JsonLd data={breadcrumbLd([{ name: "Home", path: "/" }, { name: "Films", path: "/films" }])} />
      <PageHero
        eyebrow="Film technology"
        title="Choose the film, not just the shade"
        highlight="not just the shade"
        image="/media/install-detail.jpg"
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "Films" }]}
        body="Shade is how dark film looks. Technology decides how it performs. Compare what we install, side by side, with performance data shown only when it's verified."
      />

      <section className="py-16 sm:py-24">
        <Container>
          <Tabs
            label="Film applications"
            tabs={[
              {
                key: "automotive",
                label: "Automotive",
                panel: automotive.length ? (
                  <>
                    <FilmSpecColumns films={automotive} />
                    {tiers.length ? (
                      <div className="mt-12 grid gap-px overflow-hidden border border-border bg-border sm:grid-cols-3">
                        {(["good", "better", "best"] as const).map((t) => {
                          const f = tiers.find((x) => x.tier === t);
                          const copy = { good: "Dependable looks and glare control at the best value.", better: "A step up in heat comfort for daily driving.", best: "Our strongest heat-focused option for hot climates and long commutes." }[t];
                          return (
                            <div key={t} className="bg-bg p-6">
                              <p className={cn("text-[11px] font-semibold uppercase tracking-[0.28em]", t === "best" ? "text-brand" : "text-faint")}>{t}</p>
                              <p className="mt-2 font-display text-xl font-semibold uppercase text-fg">{f?.name ?? "—"}</p>
                              <p className="mt-2 text-sm text-muted">{copy}</p>
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </>
                ) : (
                  empty("automotive")
                ),
              },
              {
                key: "architectural",
                label: "Homes & business",
                panel: architectural.length ? <FilmSpecColumns films={architectural} /> : empty("architectural"),
              },
            ]}
          />
        </Container>
      </section>

      <section className="border-y border-border bg-[#0c0c0e] py-20 sm:py-28">
        <Container className="grid gap-14 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <Eyebrow className="mb-5">VLT vs. heat rejection</Eyebrow>
            <h2 className="font-display text-[2.5rem] font-bold uppercase leading-[0.92] tracking-tight text-fg sm:text-5xl">Darker isn&apos;t always cooler</h2>
            <p className="mt-6 text-base leading-relaxed text-muted sm:text-lg">
              <strong className="font-semibold text-fg">Visible light transmission (VLT)</strong> is the share of visible light that passes through glass and film. A 20% film lets about a fifth of visible light through — it describes the look, not the heat.
            </p>
            <p className="mt-4 text-base leading-relaxed text-muted sm:text-lg">
              <strong className="font-semibold text-fg">Heat rejection</strong> comes from how a film handles infrared and total solar energy. That depends on its construction, so a lighter ceramic film can outperform a darker basic one.
            </p>
            {vltPost ? <TextLink href={`/blog/${vltPost.slug}`} className="mt-8">Read the full explainer</TextLink> : null}
          </div>
          <div className="lg:col-span-7">
            <div className="rounded-sm border border-border bg-bg p-6 sm:p-8">
              <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-faint">Visible light transmission</p>
              <div className="mt-6 grid grid-cols-6 gap-2" aria-hidden>
                {SCALE.map((v) => (
                  <div key={v} className="flex flex-col items-center gap-3">
                    <div className="relative aspect-[3/4] w-full overflow-hidden rounded-[2px] border border-white/10 bg-gradient-to-b from-[#7b8794] to-[#2c333b]">
                      <div className="absolute inset-0 bg-[#080a0e]" style={{ opacity: Math.min(0.94, 0.95 * Math.pow(1 - v / 100, 1.4)) }} />
                      <div className="absolute inset-0 bg-gradient-to-br from-white/25 via-transparent to-transparent" />
                    </div>
                    <span className="tabular font-display text-lg font-semibold text-fg">{v}%</span>
                  </div>
                ))}
              </div>
              <div className="mt-6 flex justify-between text-[11px] uppercase tracking-[0.2em] text-faint">
                <span>Darkest</span>
                <span>Lightest</span>
              </div>
              <div className="mt-8 grid gap-px overflow-hidden border border-border bg-border sm:grid-cols-2">
                <div className="bg-[#0e0e10] p-5">
                  <p className="font-display text-lg font-semibold uppercase text-fg">VLT tells you</p>
                  <p className="mt-2 text-sm text-muted">How dark the glass looks, how much privacy it adds and how it may compare with local rules.</p>
                </div>
                <div className="bg-[#0e0e10] p-5">
                  <p className="font-display text-lg font-semibold uppercase text-fg">It doesn&apos;t tell you</p>
                  <p className="mt-2 text-sm text-muted">How much heat is blocked. Look at the film technology and verified spec sheet values instead.</p>
                </div>
              </div>
            </div>
          </div>
        </Container>
      </section>

      {technologies.length ? (
        <section className="py-20 sm:py-28">
          <Container>
            <SectionHeader eyebrow="Technology explainers" title="What each construction is for" />
            <dl className="divide-y divide-border border-y border-border">
              {technologies.map((t, i) => (
                <div key={t} className="grid gap-3 py-6 sm:grid-cols-12 sm:gap-8">
                  <dt className="flex items-baseline gap-4 sm:col-span-4">
                    <span className="tabular font-display text-sm font-semibold text-brand">{String(i + 1).padStart(2, "0")}</span>
                    <span className="font-display text-2xl font-semibold uppercase tracking-[0.02em] text-fg">{FILM_TECHNOLOGY_LABELS[t] ?? t}</span>
                  </dt>
                  <dd className="text-[15px] leading-relaxed text-muted sm:col-span-8">{FILM_TECHNOLOGY_NOTES[t]}</dd>
                </div>
              ))}
            </dl>
          </Container>
        </section>
      ) : null}

      <section className="border-t border-border py-20 sm:py-24">
        <Container className="grid gap-10 lg:grid-cols-2 lg:items-center">
          <div className="flex gap-5">
            <BadgeCheck className="mt-1 size-8 shrink-0 text-brand" strokeWidth={1.5} aria-hidden />
            <div>
              <h2 className="font-display text-3xl font-bold uppercase tracking-tight text-fg sm:text-4xl">Our verified-spec rule</h2>
              <p className="mt-4 text-base leading-relaxed text-muted">
                We only publish performance numbers — UV, infrared, total solar energy rejected — after a team member has checked them against the manufacturer&apos;s current specification sheet for that exact product. Until then you&apos;ll see &ldquo;Spec sheet on request&rdquo;, and we&apos;re happy to send it.
              </p>
            </div>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row lg:justify-end">
            {site.flags.visualizer !== false ? (
              <Cta href="/visualizer" variant="secondary">
                Preview shades
              </Cta>
            ) : null}
            <Cta href="/contact?topic=automotive" variant="secondary">
              <FileText className="size-4" strokeWidth={1.75} aria-hidden /> Request a spec sheet
            </Cta>
            <Cta href="/quote" arrow>
              Get my price
            </Cta>
          </div>
        </Container>
      </section>
    </>
  );
}
