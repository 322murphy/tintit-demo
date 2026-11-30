import type { Metadata } from "next";
import Link from "next/link";
import { getSite } from "@/components/site/data";
import { pageMetadata } from "@/components/site/seo";
import { JsonLd, breadcrumbLd } from "@/components/site/json-ld";
import { money, quoteHref } from "@/components/site/sections";
import { Container, Cta, PageHero, SectionHeader } from "@/components/site/ui";
import { COVERAGE, coverageLabel } from "@/lib/catalog/coverage";
import { listAddons } from "@/lib/services/catalog";
import { featuredPriceMatrix } from "@/lib/services/site";
import { formatCents, percentLabel } from "@/lib/money";
import { cn } from "@/lib/utils";

export async function generateMetadata(): Promise<Metadata> {
  const site = await getSite();
  return pageMetadata(site, {
    title: "Window Tint Pricing",
    description: "Starting prices for popular window tint packages by vehicle type and film, calculated live by our instant quote engine.",
    path: "/pricing",
  });
}

const TIER_LABEL: Record<string, string> = { good: "Good", better: "Better", best: "Best" };

export default async function PricingPage() {
  const site = await getSite();
  const pricing = site.settings.pricing;
  const show = pricing.showPricesPublicly;
  const m = show ? await featuredPriceMatrix(site.db, site.org.id) : null;
  const addons = show ? await listAddons(site.db, site.org.id) : [];
  const deposit =
    pricing.requireDepositToBook && pricing.depositType !== "none"
      ? pricing.depositType === "percent"
        ? `A ${percentLabel(pricing.depositValue)} deposit${pricing.depositMinimumCents ? ` (minimum ${money(pricing.depositMinimumCents)})` : ""} reserves your appointment and is applied to your invoice.`
        : `A ${money(pricing.depositValue)} deposit reserves your appointment and is applied to your invoice.`
      : null;

  return (
    <>
      <JsonLd data={breadcrumbLd([{ name: "Home", path: "/" }, { name: "Pricing", path: "/pricing" }])} />
      <PageHero
        eyebrow="Pricing"
        title="Straight answers on price"
        highlight="on price"
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "Pricing" }]}
        body={
          show
            ? `Starting prices below come from the same pricing engine as our instant quote${m?.location ? `, at ${m.location.name}` : ""}. They're before tax — your exact total appears in seconds once you pick your vehicle and windows.`
            : "Pricing depends on your vehicle, the windows you choose and the film. The instant quote shows your exact price in a couple of minutes."
        }
      >
        <Cta href="/quote" arrow>
          Get my exact price
        </Cta>
      </PageHero>

      {show && m && m.packages.length && m.classes.length ? (
        <section className="py-16 sm:py-24">
          <Container className="space-y-16">
            {m.packages.map((pkg) => (
              <div key={pkg.id}>
                <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <h2 className="font-display text-4xl font-bold uppercase tracking-tight text-fg sm:text-5xl">{pkg.name}</h2>
                    {pkg.description ? <p className="mt-2 text-muted">{pkg.description}</p> : null}
                  </div>
                  <ul className="flex flex-wrap gap-2">
                    {pkg.coverageKeys.map((k) => (
                      <li key={k} className="rounded-sm border border-white/10 px-2.5 py-1 text-xs text-fg/80">
                        {COVERAGE.find((c) => c.key === k)?.short ?? coverageLabel(k)}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="scroll-thin overflow-x-auto rounded-sm border border-border">
                  <table className="w-full min-w-[640px] text-left">
                    <caption className="sr-only">
                      {pkg.name} starting prices by vehicle type and film, before tax
                    </caption>
                    <thead className="border-b border-border bg-[#0e0e10]">
                      <tr>
                        <th scope="col" className="sticky left-0 bg-[#0e0e10] px-5 py-4 text-[11px] font-semibold uppercase tracking-[0.2em] text-faint">
                          Vehicle
                        </th>
                        {m.films.map((f) => (
                          <th key={f.id} scope="col" className="px-5 py-4 text-right">
                            <span className={cn("block text-[10px] font-semibold uppercase tracking-[0.24em]", f.tier === "best" ? "text-brand" : "text-faint")}>{f.tier ? TIER_LABEL[f.tier] : ""}</span>
                            <span className="font-display text-lg font-semibold uppercase tracking-[0.04em] text-fg">{f.name}</span>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {m.classes.map((cls) => (
                        <tr key={cls.id} className="group">
                          <th scope="row" className="sticky left-0 bg-bg px-5 py-4 text-sm font-medium text-fg group-hover:bg-[#0e0e10]">
                            {cls.name}
                          </th>
                          {m.films.map((f) => {
                            const cell = cls.cells[pkg.id]?.[f.id];
                            return (
                              <td key={f.id} className="px-5 py-4 text-right group-hover:bg-[#0e0e10]">
                                {cell?.kind === "price" ? (
                                  <Link href={quoteHref(cls.key, pkg.coverageKeys, f.id)} className="inline-flex min-h-11 flex-col items-end justify-center hover:text-brand">
                                    <span className="text-[10px] uppercase tracking-[0.18em] text-faint">from</span>
                                    <span className="tabular font-display text-xl font-semibold">{money(cell.cents)}</span>
                                  </Link>
                                ) : cell?.kind === "review" ? (
                                  <span className="text-sm text-muted">Quoted after review</span>
                                ) : (
                                  <span className="text-sm text-faint">—</span>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
            <p className="max-w-3xl text-xs leading-relaxed text-faint">
              All prices are starting prices before tax, calculated live from current pricing. Final pricing depends on your exact vehicle, the glass and any existing film. Vehicles marked &ldquo;Quoted after review&rdquo; are priced by a specialist.
            </p>
          </Container>
        </section>
      ) : show ? (
        <section className="py-16">
          <Container>
            <p className="rounded-sm border border-dashed border-border-strong p-10 text-center text-muted">Package pricing isn&apos;t published yet. The instant quote will show your exact price.</p>
          </Container>
        </section>
      ) : null}

      {addons.length ? (
        <section className="border-t border-border py-16 sm:py-20">
          <Container>
            <SectionHeader eyebrow="Add-ons" title="Optional extras" />
            <ul className="divide-y divide-border border-y border-border">
              {addons.map((a) => (
                <li key={a.id} className="flex min-h-16 items-center justify-between gap-6 py-4">
                  <span>
                    <span className="block font-display text-xl font-semibold uppercase tracking-[0.03em] text-fg">{a.name}</span>
                    {a.shortDescription ? <span className="text-sm text-muted">{a.shortDescription}</span> : null}
                  </span>
                  <span className="tabular font-display text-xl font-semibold text-fg">{formatCents(a.flatPriceCents)}</span>
                </li>
              ))}
            </ul>
          </Container>
        </section>
      ) : null}

      <section className="border-t border-border bg-[#0c0c0e] py-16 sm:py-20">
        <Container className="grid gap-8 lg:grid-cols-3">
          {[
            { t: "Exact price in minutes", b: "Pick your vehicle, windows and film in the instant quote — no account and no call required." },
            { t: "Deposit to book", b: deposit ?? "Book online and pay at your appointment." },
            { t: "Minimum order", b: pricing.minimumOrderCents ? `Orders have a ${money(pricing.minimumOrderCents)} minimum before tax.` : "No minimum order." },
          ].map((x) => (
            <div key={x.t} className="border-t border-brand/60 pt-5">
              <h2 className="font-display text-2xl font-semibold uppercase tracking-[0.02em] text-fg">{x.t}</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">{x.b}</p>
            </div>
          ))}
        </Container>
      </section>
    </>
  );
}
