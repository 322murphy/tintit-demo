import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowUpRight, Scale } from "lucide-react";
import { getSite } from "@/components/site/data";
import { pageMetadata } from "@/components/site/seo";
import { JsonLd, breadcrumbLd } from "@/components/site/json-ld";
import { Container, Cta, PageHero, SectionHeader } from "@/components/site/ui";
import { Visualizer } from "@/components/site/visualizer/visualizer";
import { listPublicFilms, listPublishedTintGuidance } from "@/lib/services/site";
import { listVehicleClasses } from "@/lib/services/catalog";
import { formatInTz } from "@/lib/dates";

export async function generateMetadata(): Promise<Metadata> {
  const site = await getSite();
  return pageMetadata(site, {
    title: "Window Tint Visualizer",
    description: "Preview tint shades on a sedan, SUV, pickup, coupe or hatchback. Pick windows, film and shade, then send the setup to your instant quote.",
    path: "/visualizer",
  });
}

export default async function VisualizerPage() {
  const site = await getSite();
  if (site.flags.visualizer === false) notFound();
  const films = await listPublicFilms(site.db, site.org.id, "automotive");
  const classes = await listVehicleClasses(site.db, site.org.id);
  const guidance = await listPublishedTintGuidance(site.db, site.org.id);
  const tz = site.settings.regional.timezone;

  return (
    <>
      <JsonLd data={breadcrumbLd([{ name: "Home", path: "/" }, { name: "Visualizer", path: "/visualizer" }])} />
      <PageHero
        eyebrow="Shade visualizer"
        title="See the shade before you commit"
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "Visualizer" }]}
        body="Choose a body style and paint, tap the windows you want tinted and compare shades side by side. When it looks right, send the setup straight to your instant quote."
      />
      <section className="py-10 sm:py-14">
        <Container>
          <Visualizer films={films.map((f) => ({ id: f.id, name: f.name, technology: f.technology, tier: f.tier, vltOptions: f.vltOptions }))} classKeys={classes.map((c) => c.key)} />
        </Container>
      </section>

      <section id="guidance" className="scroll-mt-28 border-t border-border py-20 sm:py-24">
        <Container>
          <SectionHeader
            eyebrow="Tint rules"
            title="Check the guidance for your area"
            body="Allowed darkness differs by jurisdiction and by window. We only publish guidance a team member has verified against an official source, with the date it took effect."
          />
          {guidance.length ? (
            <div className="overflow-x-auto rounded-sm border border-border">
              <table className="w-full min-w-[720px] text-left text-sm">
                <caption className="sr-only">Published tint guidance by jurisdiction</caption>
                <thead className="border-b border-border bg-[#0e0e10] text-[11px] uppercase tracking-[0.18em] text-faint">
                  <tr>
                    <th scope="col" className="px-5 py-3 font-semibold">Jurisdiction</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Front sides</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Rear sides</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Rear window</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Windshield</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {guidance.map((g) => (
                    <tr key={g.id} className="align-top">
                      <th scope="row" className="px-5 py-4 font-display text-lg font-semibold uppercase tracking-[0.04em] text-fg">
                        {g.jurisdiction}
                        <p className="mt-1 max-w-xs font-sans text-xs font-normal normal-case tracking-normal text-muted">{g.summary}</p>
                      </th>
                      <td className="tabular px-5 py-4 text-fg/90">{g.frontSideVlt != null ? `${g.frontSideVlt}% VLT` : "—"}</td>
                      <td className="tabular px-5 py-4 text-fg/90">{g.rearSideVlt != null ? `${g.rearSideVlt}% VLT` : "—"}</td>
                      <td className="tabular px-5 py-4 text-fg/90">{g.rearWindowVlt != null ? `${g.rearWindowVlt}% VLT` : "—"}</td>
                      <td className="px-5 py-4 text-fg/90">{g.windshieldRule ?? "—"}</td>
                      <td className="px-5 py-4 text-xs text-muted">
                        {g.sourceUrl ? (
                          <a href={g.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 font-semibold text-fg underline decoration-brand underline-offset-4">
                            Official source <ArrowUpRight className="size-3" aria-hidden />
                          </a>
                        ) : null}
                        {g.effectiveOn ? <p>Effective {formatInTz(`${g.effectiveOn}T12:00:00Z`, "UTC", "date")}</p> : null}
                        {g.verifiedAt ? <p>Verified {formatInTz(g.verifiedAt, tz, "date")}</p> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="flex flex-col gap-5 rounded-sm border border-border bg-[#0e0e10] p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
              <div className="flex gap-4">
                <Scale className="mt-0.5 size-6 shrink-0 text-brand" strokeWidth={1.5} aria-hidden />
                <p className="max-w-2xl text-base text-fg/90">We haven&apos;t published verified tint guidance for your area yet — ask our team before choosing a shade.</p>
              </div>
              <Cta href="/contact" variant="secondary">
                Ask our team
              </Cta>
            </div>
          )}
          <p className="mt-5 max-w-3xl text-xs leading-relaxed text-faint">Guidance is informational and can change. Medical and other exemptions may require documentation. Vehicle owners are responsible for complying with local regulations.</p>
        </Container>
      </section>
    </>
  );
}
