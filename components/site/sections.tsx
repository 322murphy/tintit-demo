import Link from "next/link";
import { ArrowRight, ArrowUpRight, Check, Clock, MapPin, Phone, ShieldAlert } from "lucide-react";
import type { CmsSection } from "@/lib/db/schema";
import { COVERAGE, FILM_TECHNOLOGY_LABELS, FILM_TECHNOLOGY_NOTES, coverageLabel } from "@/lib/catalog/coverage";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  WEEKDAY_NAMES,
  WEEK_ORDER,
  featuredPriceMatrix,
  hoursLabel,
  listApprovedTestimonials,
  listGallery,
  listPublicFilms,
  listPublishedFaqs,
  listWebsiteServices,
  locationAddress,
  mapsUrl,
  openStatus,
  zoneLabel,
  type PriceMatrix,
  type PublicFilm,
  type SiteLocation,
} from "@/lib/services/site";
import type { SiteContext } from "./data";
import { JsonLd, faqLd } from "./json-ld";
import { Markdown } from "./markdown";
import { PhoneLink } from "./phone-link";
import { Container, Cta, DisplayTitle, Eyebrow, SampleTag, SectionHeader, Stars, TextLink } from "./ui";
import { CarArt } from "./visualizer/car-art";

/* ────────────────────────────────────────────────────────────────────────────
 * CMS section renderer. Section types and props mirror lib/db/seed-content.ts
 * and Admin → Website CMS. Data-driven sections read live, published data.
 * ──────────────────────────────────────────────────────────────────────────── */

export type SectionEnv = {
  site: SiteContext;
  page?: { slug: string; title: string; kind: string; requiresLegalReview: boolean } | null;
  isHome?: boolean;
};

type Props = Record<string, unknown>;
type Link_ = { label: string; href: string };

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const bool = (v: unknown) => v === true || v === "true";
function cta(v: unknown): Link_ | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const label = str(o.label);
  const href = str(o.href);
  return label && href ? { label, href } : null;
}
function items(v: unknown): { title: string; body: string | null }[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((x) => (x && typeof x === "object" ? (x as Record<string, unknown>) : {}))
    .map((x) => ({ title: str(x.title) ?? "", body: str(x.body) }))
    .filter((x) => x.title);
}
function strings(v: unknown) {
  return Array.isArray(v) ? v.map(str).filter((x): x is string => Boolean(x)) : [];
}

/** Resolves a CMS href: bare "tel:" uses the company phone; returns null when it can't resolve. */
function resolveHref(href: string, env: SectionEnv) {
  if (href === "tel:" || href === "tel") return env.site.phone?.href ?? null;
  return href;
}

export function money(cents: number) {
  return formatCents(cents).replace(/\.00$/, "");
}

export function Sections({ sections, env }: { sections: CmsSection[]; env: SectionEnv }) {
  return (
    <>
      {sections.map((s, i) => (
        <Section key={s.id ?? i} section={s} env={env} index={i} />
      ))}
    </>
  );
}

function Section({ section, env, index }: { section: CmsSection; env: SectionEnv; index: number }) {
  const p = section.props ?? {};
  switch (section.type) {
    case "hero":
      return <Hero p={p} env={env} first={index === 0} />;
    case "serviceGrid":
      return <ServiceGrid p={p} env={env} />;
    case "filmCompare":
      return <FilmCompare p={p} env={env} />;
    case "split":
      return <Split p={p} env={env} />;
    case "visualizerTeaser":
      return env.site.flags.visualizer === false ? null : <VisualizerTeaser p={p} />;
    case "packages":
      return <Packages p={p} env={env} />;
    case "steps":
      return <Steps p={p} />;
    case "gallery":
      return <GallerySection p={p} env={env} />;
    case "testimonials":
      return <Testimonials p={p} env={env} />;
    case "faq":
      return <FaqSection p={p} env={env} />;
    case "locations":
      return <LocationsSection p={p} env={env} />;
    case "cta":
      return <CtaBand p={p} env={env} />;
    case "features":
      return <Features p={p} />;
    case "richText":
      return <RichText p={p} env={env} />;
    default:
      return null;
  }
}

/* ─────────────────────────────── hero ─────────────────────────────── */

function Hero({ p, env, first }: { p: Props; env: SectionEnv; first: boolean }) {
  const title = str(p.title) ?? env.page?.title ?? "";
  const image = str(p.image);
  const primary = cta(p.primaryCta);
  const secondary = cta(p.secondaryCta);
  const Tag = first ? "h1" : "h2";
  return (
    <section className={cn("relative isolate flex items-end overflow-hidden bg-bg", env.isHome ? "min-h-[min(92svh,960px)]" : "min-h-[min(72svh,760px)]")}>
      <div aria-hidden className="absolute inset-0 -z-30 bg-[radial-gradient(ellipse_80%_60%_at_70%_40%,#1d1d22_0%,#0a0a0b_70%)]" />
      {image ? (
        <img src={image} alt="" width={1920} height={1080} fetchPriority={first ? "high" : "auto"} loading={first ? "eager" : "lazy"} className="absolute inset-0 -z-20 h-full w-full object-cover object-[65%_center]" />
      ) : null}
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-r from-bg via-bg/75 to-bg/10" />
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-bg via-bg/20 to-bg/40" />
      <div aria-hidden className="absolute inset-x-0 bottom-0 -z-10 h-px bg-gradient-to-r from-transparent via-white/15 to-transparent" />

      <Container className={cn("pt-28", env.isHome ? "pb-10 sm:pb-12" : "pb-16 sm:pb-20")}>
        <div className="animate-rise max-w-4xl">
          {str(p.eyebrow) ? <Eyebrow className="mb-6 text-fg/70">{str(p.eyebrow)}</Eyebrow> : null}
          <DisplayTitle as={Tag} title={title} highlight={str(p.highlight)} className="text-[clamp(3rem,8vw,6.5rem)]" />
          {str(p.subtitle) ? <p className="mt-7 max-w-xl text-lg leading-relaxed text-fg/75 sm:text-xl">{str(p.subtitle)}</p> : null}
          {primary || secondary ? (
            <div className="mt-10 flex flex-col gap-3 sm:flex-row">
              {primary ? (
                <Cta href={resolveHref(primary.href, env) ?? "/quote"} arrow>
                  {primary.label}
                </Cta>
              ) : null}
              {secondary && resolveHref(secondary.href, env) ? (
                <Cta href={resolveHref(secondary.href, env)!} variant="secondary">
                  {secondary.label}
                </Cta>
              ) : null}
            </div>
          ) : null}
        </div>
        {env.isHome && env.site.locations.length ? <HeroFacts site={env.site} /> : null}
      </Container>
    </section>
  );
}

function HeroFacts({ site }: { site: SiteContext }) {
  return (
    <div className="mt-16 grid gap-px overflow-hidden rounded-sm border border-white/10 bg-white/10 sm:mt-24 sm:grid-cols-2 lg:grid-cols-4">
      {site.locations.slice(0, 3).map((l) => {
        const s = openStatus(l.hours, l.timezone);
        return (
          <Link key={l.id} href={`/locations/${l.slug}`} className="group flex min-h-20 flex-col justify-center bg-bg/70 px-5 py-4 backdrop-blur-md transition-colors hover:bg-bg/90">
            <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-faint">
              <span aria-hidden className={cn("size-1.5 rounded-full", s.open ? "bg-success" : "bg-faint")} />
              {l.name}
            </span>
            <span className="mt-1.5 text-sm text-fg/85">
              {[l.city, l.state].filter(Boolean).join(", ") || l.name} · <span className="text-muted">{s.label}</span>
            </span>
          </Link>
        );
      })}
      {site.phone ? (
        <PhoneLink href={site.phone.href} placement="hero" className="group flex min-h-20 flex-col justify-center bg-bg/70 px-5 py-4 backdrop-blur-md transition-colors hover:bg-bg/90">
          <span className="text-[11px] font-semibold uppercase tracking-[0.22em] text-faint">Call the shop</span>
          <span className="tabular mt-1.5 flex items-center gap-2 text-sm text-fg">
            <Phone className="size-3.5 text-brand" strokeWidth={1.75} aria-hidden />
            {site.phone.display}
          </span>
        </PhoneLink>
      ) : null}
    </div>
  );
}

/* ─────────────────────────────── services ─────────────────────────────── */

async function ServiceGrid({ p, env }: { p: Props; env: SectionEnv }) {
  const groups = await listWebsiteServices(env.site.db, env.site.org.id);
  if (!groups.length) return null;
  const gallery = await listGallery(env.site.db, env.site.org.id);
  const imageFor = (key: string) => gallery.find((g) => g.category === key);
  return (
    <section className="py-20 sm:py-28">
      <Container>
        <SectionHeader eyebrow={str(p.eyebrow)} title={str(p.title)} body={str(p.body)} />
        <div className="border-t border-border">
          {groups.map((g, gi) => {
            const img = imageFor(g.key);
            return (
              <div key={g.key} className="grid gap-8 border-b border-border py-10 lg:grid-cols-12 lg:gap-12 lg:py-12">
                <div className="flex gap-6 lg:col-span-4 lg:flex-col">
                  <div className="flex items-baseline gap-4">
                    <span className="tabular font-display text-sm font-semibold text-brand">{String(gi + 1).padStart(2, "0")}</span>
                    <h3 className="font-display text-3xl font-bold uppercase tracking-tight text-fg sm:text-4xl">{g.name}</h3>
                  </div>
                  {img ? (
                    <div className="relative ml-auto hidden aspect-[16/10] w-40 shrink-0 overflow-hidden rounded-sm bg-surface sm:block lg:ml-0 lg:w-full lg:max-w-xs">
                      <img src={img.imageUrl} alt={img.alt} width={640} height={400} loading="lazy" className="h-full w-full object-cover opacity-80 grayscale-[30%]" />
                      {img.isSample ? <SampleTag className="absolute left-2 top-2">Sample image</SampleTag> : null}
                    </div>
                  ) : null}
                </div>
                <ul className="divide-y divide-border lg:col-span-8">
                  {g.services.map((s) => {
                    const inner = (
                      <>
                        <span className="min-w-0">
                          <span className="block font-display text-xl font-semibold uppercase tracking-[0.03em] text-fg">{s.name}</span>
                          {s.shortDescription ? <span className="mt-1 block text-sm text-muted">{s.shortDescription}</span> : null}
                        </span>
                        {s.href ? <ArrowUpRight className="size-5 shrink-0 text-faint transition-colors group-hover:text-brand" strokeWidth={1.5} aria-hidden /> : null}
                      </>
                    );
                    return (
                      <li key={s.id}>
                        {s.href ? (
                          <Link href={s.href} className="group flex min-h-16 items-center justify-between gap-6 py-4 transition-colors hover:bg-white/[0.02]">
                            {inner}
                          </Link>
                        ) : (
                          <div className="flex min-h-16 items-center justify-between gap-6 py-4">{inner}</div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </Container>
    </section>
  );
}

/* ─────────────────────────────── films ─────────────────────────────── */

const TIER_LABEL: Record<string, string> = { good: "Good", better: "Better", best: "Best" };

export function FilmSpecColumns({ films, compact }: { films: PublicFilm[]; compact?: boolean }) {
  return (
    <div className={cn("grid gap-px overflow-hidden rounded-sm border border-border bg-border", films.length >= 3 ? "md:grid-cols-3" : films.length === 2 ? "md:grid-cols-2" : "")}>
      {films.map((f) => {
        const best = f.tier === "best";
        const s = f.specs ?? {};
        const specRows: [string, number | null | undefined][] = [
          ["UV rejection", s.uvRejectionPct],
          ["IR rejection", s.irRejectionPct],
          ["Total solar energy rejected", s.tserPct],
          ["Glare reduction", s.glareReductionPct],
        ];
        const verified = f.specVerified && specRows.some(([, v]) => v != null);
        return (
          <article key={f.id} className="relative flex flex-col bg-[#0e0e10] p-6 sm:p-8">
            <div aria-hidden className={cn("absolute inset-x-0 top-0 h-0.5", best ? "bg-brand" : "bg-white/10")} />
            <div className="flex items-center justify-between gap-3">
              <span className={cn("text-[11px] font-semibold uppercase tracking-[0.28em]", best ? "text-brand" : "text-faint")}>{f.tier ? TIER_LABEL[f.tier] : FILM_TECHNOLOGY_LABELS[f.technology]}</span>
              <span className="rounded-sm border border-white/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">{FILM_TECHNOLOGY_LABELS[f.technology] ?? f.technology}</span>
            </div>
            <h3 className="mt-5 font-display text-3xl font-bold uppercase leading-none tracking-tight text-fg">{f.name}</h3>
            <p className="mt-4 text-sm leading-relaxed text-muted">{FILM_TECHNOLOGY_NOTES[f.technology] ?? f.description}</p>
            <dl className="mt-6 divide-y divide-border border-y border-border text-sm">
              {f.vltOptions.length ? (
                <SpecRow label="Shades (VLT)">
                  <span className="tabular">{f.vltOptions.map((v) => `${v}%`).join(" · ")}</span>
                </SpecRow>
              ) : null}
              {verified ? (
                specRows
                  .filter(([, v]) => v != null)
                  .map(([label, v]) => (
                    <SpecRow key={label} label={label}>
                      <span className="tabular">{v}%</span>
                    </SpecRow>
                  ))
              ) : (
                <SpecRow label="Performance data">
                  <span className="text-muted">Spec sheet on request</span>
                </SpecRow>
              )}
              {!compact && f.warrantyLabel ? (
                <SpecRow label="Warranty">
                  <span className="text-right">{f.warrantyLabel}</span>
                </SpecRow>
              ) : null}
            </dl>
            {verified && f.specSource ? <p className="mt-3 text-[11px] text-faint">Source: {f.specSource}</p> : null}
          </article>
        );
      })}
    </div>
  );
}

function SpecRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-6 py-3">
      <dt className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.18em] text-faint">{label}</dt>
      <dd className="text-right text-fg/90">{children}</dd>
    </div>
  );
}

async function FilmCompare({ p, env }: { p: Props; env: SectionEnv }) {
  const films = await listPublicFilms(env.site.db, env.site.org.id, "automotive");
  if (!films.length) return null;
  return (
    <section className="border-y border-border bg-[#0c0c0e] py-20 sm:py-28">
      <Container>
        <SectionHeader eyebrow={str(p.eyebrow)} title={str(p.title)} body={str(p.body)} action={<TextLink href="/films">Compare all films</TextLink>} />
        <FilmSpecColumns films={films.slice(0, 3)} compact />
        <p className="mt-6 max-w-3xl text-xs leading-relaxed text-faint">
          Performance figures are shown only when verified against the manufacturer&apos;s specification sheet. VLT describes visible light only — heat rejection depends on the film&apos;s construction.
        </p>
      </Container>
    </section>
  );
}

/* ─────────────────────────────── split ─────────────────────────────── */

function Split({ p, env }: { p: Props; env: SectionEnv }) {
  const image = str(p.image);
  const reverse = bool(p.reverse);
  const bullets = strings(p.bullets);
  const link = cta(p.cta);
  return (
    <section className="py-20 sm:py-28">
      <Container className="grid items-center gap-12 lg:grid-cols-2 lg:gap-20">
        <div className={cn("relative", reverse && "lg:order-2")}>
          <div className="relative aspect-[4/3] overflow-hidden rounded-sm bg-surface lg:aspect-[5/6]">
            {image ? (
              <img src={image} alt="" width={1200} height={1440} loading="lazy" className="h-full w-full object-cover" />
            ) : null}
            <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-bg/50 via-transparent to-transparent" />
          </div>
          <CornerMarks />
        </div>
        <div className={cn(reverse && "lg:order-1")}>
          {str(p.eyebrow) ? <Eyebrow className="mb-5">{str(p.eyebrow)}</Eyebrow> : null}
          {str(p.title) ? <DisplayTitle title={str(p.title)!} chrome={false} className="text-[2.5rem] sm:text-5xl lg:text-6xl" /> : null}
          {str(p.body) ? <p className="mt-6 text-base leading-relaxed text-muted sm:text-lg">{str(p.body)}</p> : null}
          {bullets.length ? (
            <ul className="mt-8 divide-y divide-border border-y border-border">
              {bullets.map((b) => (
                <li key={b} className="flex items-start gap-4 py-4 text-[15px] text-fg/90">
                  <Check className="mt-0.5 size-4 shrink-0 text-brand" strokeWidth={2} aria-hidden />
                  {b}
                </li>
              ))}
            </ul>
          ) : null}
          {link && resolveHref(link.href, env) ? <TextLink href={resolveHref(link.href, env)!} className="mt-8">{link.label}</TextLink> : null}
        </div>
      </Container>
    </section>
  );
}

function CornerMarks() {
  const c = "absolute size-5 border-brand";
  return (
    <div aria-hidden className="pointer-events-none absolute -inset-3">
      <span className={cn(c, "left-0 top-0 border-l border-t")} />
      <span className={cn(c, "right-0 top-0 border-r border-t")} />
      <span className={cn(c, "bottom-0 left-0 border-b border-l")} />
      <span className={cn(c, "bottom-0 right-0 border-b border-r")} />
    </div>
  );
}

/* ─────────────────────────────── visualizer teaser ─────────────────────────────── */

const TEASER_SHADES = [70, 50, 35, 20, 15, 5];

function VisualizerTeaser({ p }: { p: Props }) {
  const link = cta(p.cta) ?? { label: "Open the visualizer", href: "/visualizer" };
  return (
    <section className="relative overflow-hidden border-y border-border bg-[#0b0b0d] py-20 sm:py-28">
      <div aria-hidden className="absolute inset-0 bg-[radial-gradient(ellipse_60%_50%_at_70%_60%,rgba(255,255,255,0.06),transparent_70%)]" />
      <Container className="relative grid items-center gap-12 lg:grid-cols-12">
        <div className="lg:col-span-5">
          {str(p.eyebrow) ? <Eyebrow className="mb-5">{str(p.eyebrow)}</Eyebrow> : null}
          {str(p.title) ? <DisplayTitle title={str(p.title)!} chrome={false} className="text-[2.5rem] sm:text-5xl lg:text-6xl" /> : null}
          {str(p.body) ? <p className="mt-6 text-base leading-relaxed text-muted sm:text-lg">{str(p.body)}</p> : null}
          <div className="mt-10">
            <Cta href={link.href} arrow>
              {link.label}
            </Cta>
          </div>
        </div>
        <div className="lg:col-span-7">
          <div className="relative">
            <CarArt body="sedan" view="side" paint="#c9ccd1" vlt={20} technology="ceramic" coverage={["front_two", "rear_sides", "rear_windshield"]} idPrefix="teaser" />
            <div aria-hidden className="mx-auto -mt-4 h-6 w-4/5 rounded-[50%] bg-black/70 blur-xl" />
          </div>
          <div className="mt-8 flex items-center justify-between gap-2" aria-hidden>
            {TEASER_SHADES.map((v) => (
              <div key={v} className="flex flex-1 flex-col items-center gap-2">
                <span className="h-2 w-full rounded-[1px] border border-white/10" style={{ background: `rgba(8,10,14,${(0.95 * Math.pow(1 - v / 100, 1.4)).toFixed(2)})` }} />
                <span className={cn("tabular text-[11px] font-semibold tracking-[0.12em]", v === 20 ? "text-brand" : "text-faint")}>{v}%</span>
              </div>
            ))}
          </div>
          <p className="mt-4 text-center text-[11px] uppercase tracking-[0.2em] text-faint">Shown: 20% on side and rear glass · approximation</p>
        </div>
      </Container>
    </section>
  );
}

/* ─────────────────────────────── packages ─────────────────────────────── */

export async function loadSedanMatrix(env: SectionEnv) {
  let m = await featuredPriceMatrix(env.site.db, env.site.org.id, { classKeys: ["sedan"] });
  if (!m.classes.length) {
    const all = await featuredPriceMatrix(env.site.db, env.site.org.id);
    const first = all.classes.find((c) => !c.requiresManualReview);
    m = { ...all, classes: first ? [first] : [] };
  }
  return m;
}

export function quoteHref(classKey: string | null, coverageKeys: string[], filmId?: string) {
  const sp = new URLSearchParams();
  if (classKey) sp.set("class", classKey);
  if (coverageKeys.length) sp.set("coverage", coverageKeys.join(","));
  if (filmId) sp.set("film", filmId);
  const q = sp.toString().replace(/%2C/g, ",");
  return q ? `/quote?${q}` : "/quote";
}

async function Packages({ p, env }: { p: Props; env: SectionEnv }) {
  const m: PriceMatrix = await loadSedanMatrix(env);
  if (!m.packages.length) return null;
  const cls = m.classes[0] ?? null;
  const showPrices = env.site.settings.pricing.showPricesPublicly && Boolean(cls);
  return (
    <section className="py-20 sm:py-28">
      <Container>
        <SectionHeader eyebrow={str(p.eyebrow)} title={str(p.title)} body={str(p.body)} action={<TextLink href="/pricing">Full price guide</TextLink>} />
        <div className={cn("grid gap-6", m.packages.length > 1 && "lg:grid-cols-2")}>
          {m.packages.map((pkg, i) => (
            <article key={pkg.id} className="relative flex flex-col border border-border bg-[#0e0e10] p-6 sm:p-10">
              <div aria-hidden className={cn("absolute inset-x-0 top-0 h-0.5", i === m.packages.length - 1 ? "bg-brand" : "bg-white/10")} />
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h3 className="font-display text-4xl font-bold uppercase tracking-tight text-fg">{pkg.name}</h3>
                {cls ? <span className="text-[11px] font-semibold uppercase tracking-[0.22em] text-faint">{cls.name}</span> : null}
              </div>
              {pkg.description ? <p className="mt-3 text-muted">{pkg.description}</p> : null}
              <ul className="mt-6 flex flex-wrap gap-2">
                {pkg.coverageKeys.map((k) => (
                  <li key={k} className="rounded-sm border border-white/10 px-2.5 py-1 text-xs text-fg/80">
                    {COVERAGE.find((c) => c.key === k)?.short ?? coverageLabel(k)}
                  </li>
                ))}
              </ul>
              <ul className="mt-8 flex-1 divide-y divide-border border-y border-border">
                {m.films.map((f) => {
                  const cell = cls?.cells[pkg.id]?.[f.id];
                  return (
                    <li key={f.id}>
                      <Link href={quoteHref(cls?.key ?? null, pkg.coverageKeys, f.id)} className="group flex min-h-16 items-center justify-between gap-4 py-4">
                        <span>
                          <span className="block text-[11px] font-semibold uppercase tracking-[0.22em] text-faint">{f.tier ? TIER_LABEL[f.tier] : ""}</span>
                          <span className="font-display text-lg font-semibold uppercase tracking-[0.04em] text-fg">{f.name}</span>
                        </span>
                        <span className="flex items-center gap-4">
                          {showPrices && cell?.kind === "price" ? (
                            <span className="text-right">
                              <span className="block text-[10px] uppercase tracking-[0.18em] text-faint">from</span>
                              <span className="tabular font-display text-2xl font-semibold text-fg">{money(cell.cents)}</span>
                            </span>
                          ) : (
                            <span className="text-sm text-muted">{cell?.kind === "review" ? "Quoted after review" : "Get your price"}</span>
                          )}
                          <ArrowRight className="size-4 text-faint transition-all group-hover:translate-x-0.5 group-hover:text-brand" strokeWidth={1.75} aria-hidden />
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </article>
          ))}
        </div>
        {showPrices ? (
          <p className="mt-6 text-xs leading-relaxed text-faint">
            Starting prices for a {cls!.name.toLowerCase()}{m.location ? ` at ${m.location.name}` : ""}, before tax, calculated live by our quoting engine. Your exact price depends on your vehicle, windows and film.
          </p>
        ) : null}
      </Container>
    </section>
  );
}

/* ─────────────────────────────── steps & features ─────────────────────────────── */

function Steps({ p }: { p: Props }) {
  const list = items(p.items);
  if (!list.length) return null;
  return (
    <section className="border-y border-border bg-[#0c0c0e] py-20 sm:py-28">
      <Container>
        <SectionHeader eyebrow={str(p.eyebrow)} title={str(p.title)} body={str(p.body)} />
        <ol className={cn("grid gap-px overflow-hidden border border-border bg-border sm:grid-cols-2", list.length >= 4 ? "lg:grid-cols-4" : list.length === 3 ? "lg:grid-cols-3" : "")}>
          {list.map((s, i) => (
            <li key={s.title} className="flex flex-col bg-[#0c0c0e] p-6 sm:p-8">
              <span aria-hidden className="tabular font-display text-7xl font-bold leading-none text-transparent [-webkit-text-stroke:1px_rgba(255,255,255,0.28)]">
                {String(i + 1).padStart(2, "0")}
              </span>
              <span className="sr-only">Step {i + 1}: </span>
              <h3 className="mt-8 font-display text-2xl font-semibold uppercase tracking-[0.02em] text-fg">{s.title}</h3>
              {s.body ? <p className="mt-3 text-sm leading-relaxed text-muted">{s.body}</p> : null}
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}

function Features({ p }: { p: Props }) {
  const list = items(p.items);
  if (!list.length) return null;
  return (
    <section className="py-20 sm:py-28">
      <Container>
        <SectionHeader eyebrow={str(p.eyebrow)} title={str(p.title)} body={str(p.body)} />
        <ul className={cn("grid border-t border-border sm:grid-cols-2", list.length % 3 === 0 ? "lg:grid-cols-3" : list.length >= 4 ? "lg:grid-cols-4" : "")}>
          {list.map((f, i) => (
            <li key={f.title} className="border-b border-border py-8 sm:pr-10">
              <span className="tabular font-display text-sm font-semibold text-brand">{String(i + 1).padStart(2, "0")}</span>
              <h3 className="mt-4 font-display text-2xl font-semibold uppercase tracking-[0.02em] text-fg">{f.title}</h3>
              {f.body ? <p className="mt-3 text-sm leading-relaxed text-muted">{f.body}</p> : null}
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

/* ─────────────────────────────── gallery ─────────────────────────────── */

export function GalleryGrid({ rows, feature = true }: { rows: Awaited<ReturnType<typeof listGallery>>; feature?: boolean }) {
  return (
    <ul className={cn("grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4", feature && "lg:auto-rows-[260px]")}>
      {rows.map((g, i) => (
        <li key={g.id} className={cn("group relative overflow-hidden rounded-sm bg-surface", feature && i === 0 ? "aspect-[4/3] sm:col-span-2 lg:row-span-2 lg:aspect-auto" : feature ? "aspect-[4/3] lg:aspect-auto" : "aspect-[4/3]")}>
          <img src={g.imageUrl} alt={g.alt || g.title} width={1200} height={900} loading="lazy" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.03]" />
          <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-transparent" />
          {g.isSample ? <SampleTag className="absolute left-3 top-3">Sample image</SampleTag> : null}
          <div className="absolute inset-x-0 bottom-0 p-4 sm:p-5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-brand">{g.category}</p>
            <p className="mt-1 font-display text-lg font-semibold uppercase tracking-[0.03em] text-fg">{g.title}</p>
            {g.caption ? <p className="mt-1 text-xs text-fg/70">{g.caption}</p> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

async function GallerySection({ p, env }: { p: Props; env: SectionEnv }) {
  const rows = await listGallery(env.site.db, env.site.org.id, str(p.category));
  if (!rows.length) return null;
  return (
    <section className="py-20 sm:py-28">
      <Container>
        <SectionHeader eyebrow={str(p.eyebrow)} title={str(p.title)} body={str(p.body)} action={<TextLink href={str(p.category) ? `/gallery?category=${str(p.category)}` : "/gallery"}>View the gallery</TextLink>} />
        <GalleryGrid rows={rows.slice(0, 5)} />
      </Container>
    </section>
  );
}

/* ─────────────────────────────── testimonials ─────────────────────────────── */

export function TestimonialList({ rows }: { rows: Awaited<ReturnType<typeof listApprovedTestimonials>> }) {
  return (
    <ul className="grid gap-px overflow-hidden border border-border bg-border md:grid-cols-2 lg:grid-cols-3">
      {rows.map((t) => (
        <li key={t.id} className="flex flex-col bg-[#0c0c0e] p-6 sm:p-8">
          <div className="flex items-center justify-between gap-3">
            {t.rating ? <Stars rating={t.rating} /> : <span />}
            {t.isSample ? <SampleTag>Sample</SampleTag> : t.isVerified ? <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-success">Verified customer</span> : null}
          </div>
          <blockquote className="mt-6 flex-1">
            <p className="text-lg leading-relaxed text-fg/90">&ldquo;{t.body}&rdquo;</p>
          </blockquote>
          <footer className="mt-6 border-t border-border pt-4">
            <p className="font-display text-base font-semibold uppercase tracking-[0.06em] text-fg">{t.authorName}</p>
            {t.isSample ? (
              <p className="mt-1 text-xs text-warning">Sample testimonial — replace with verified reviews</p>
            ) : t.source && t.source !== "direct" ? (
              <p className="mt-1 text-xs text-faint">
                {t.sourceUrl ? (
                  <a href={t.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-fg">
                    via {t.source}
                  </a>
                ) : (
                  <>via {t.source}</>
                )}
              </p>
            ) : null}
          </footer>
        </li>
      ))}
    </ul>
  );
}

async function Testimonials({ p, env }: { p: Props; env: SectionEnv }) {
  const rows = await listApprovedTestimonials(env.site.db, env.site.org.id, 6);
  if (!rows.length) return null;
  return (
    <section className="border-y border-border bg-[#0c0c0e] py-20 sm:py-28">
      <Container>
        <SectionHeader eyebrow={str(p.eyebrow)} title={str(p.title)} body={str(p.body)} action={<TextLink href="/reviews">All reviews</TextLink>} />
        <TestimonialList rows={rows.slice(0, 3)} />
      </Container>
    </section>
  );
}

/* ─────────────────────────────── FAQ ─────────────────────────────── */

export function FaqList({ rows }: { rows: { id: string; question: string; answer: string }[] }) {
  return (
    <div className="divide-y divide-border border-y border-border">
      {rows.map((f) => (
        <details key={f.id} className="group">
          <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-6 py-5 text-left [&::-webkit-details-marker]:hidden">
            <span className="text-base font-medium text-fg sm:text-lg">{f.question}</span>
            <span aria-hidden className="relative size-4 shrink-0">
              <span className="absolute left-0 top-1/2 h-px w-4 -translate-y-1/2 bg-brand" />
              <span className="absolute left-1/2 top-0 h-4 w-px -translate-x-1/2 bg-brand transition-transform group-open:scale-y-0" />
            </span>
          </summary>
          <p className="max-w-3xl pb-6 pr-10 text-[15px] leading-relaxed text-muted">{f.answer}</p>
        </details>
      ))}
    </div>
  );
}

async function FaqSection({ p, env }: { p: Props; env: SectionEnv }) {
  const rows = await listPublishedFaqs(env.site.db, env.site.org.id, { category: str(p.category) });
  if (!rows.length) return null;
  const shown = rows.slice(0, 8);
  return (
    <section className="py-20 sm:py-28">
      <JsonLd data={faqLd(shown)} />
      <Container className="grid gap-12 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <SectionHeader eyebrow={str(p.eyebrow)} title={str(p.title)} body={str(p.body)} className="mb-8" />
          <TextLink href="/faq">All questions</TextLink>
        </div>
        <div className="lg:col-span-8">
          <FaqList rows={shown} />
        </div>
      </Container>
    </section>
  );
}

/* ─────────────────────────────── locations ─────────────────────────────── */

export function LocationCard({ l, site, embed = false, headingLevel = 3 }: { l: SiteLocation; site: SiteContext; embed?: boolean; headingLevel?: 2 | 3 }) {
  const addr = locationAddress(l);
  const status = openStatus(l.hours, l.timezone);
  const phone = l.phone || site.company.phone;
  const H = headingLevel === 2 ? "h2" : "h3";
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY;
  return (
    <article className="flex flex-col bg-[#0e0e10]">
      {embed && key && addr.full ? (
        <iframe
          title={`Map of ${l.name}`}
          src={`https://www.google.com/maps/embed/v1/place?key=${encodeURIComponent(key)}&q=${encodeURIComponent(addr.full)}`}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
          className="aspect-[16/9] w-full border-0 grayscale invert-[0.9] hue-rotate-180"
        />
      ) : null}
      <div className="flex flex-1 flex-col p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <H className="font-display text-3xl font-bold uppercase tracking-tight text-fg">
            <Link href={`/locations/${l.slug}`} className="hover:text-brand">
              {l.name}
            </Link>
          </H>
          <span className={cn("inline-flex items-center gap-2 rounded-sm border px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.14em]", status.open ? "border-success/30 text-success" : "border-white/10 text-muted")}>
            <span aria-hidden className={cn("size-1.5 rounded-full", status.open ? "bg-success" : "bg-faint")} />
            {status.label}
          </span>
        </div>
        {l.description ? <p className="mt-3 text-sm text-muted">{l.description}</p> : null}
        <div className="mt-6 grid gap-6 sm:grid-cols-2">
          <div className="space-y-3 text-sm">
            {addr.full ? (
              <p className="flex gap-3 text-fg/85">
                <MapPin className="mt-0.5 size-4 shrink-0 text-brand" strokeWidth={1.75} aria-hidden />
                <span>
                  {addr.street}
                  {addr.street ? <br /> : null}
                  {addr.cityLine}
                </span>
              </p>
            ) : null}
            {phone ? (
              <PhoneLink href={`tel:${phone.replace(/[^\d+]/g, "")}`} placement="location" className="flex min-h-11 items-center gap-3 text-fg hover:text-brand">
                <Phone className="size-4 shrink-0 text-brand" strokeWidth={1.75} aria-hidden />
                <span className="tabular">{phone}</span>
              </PhoneLink>
            ) : null}
            <a href={mapsUrl(l)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-fg underline decoration-brand underline-offset-4 hover:text-brand">
              Directions <ArrowUpRight className="size-3.5" aria-hidden />
            </a>
          </div>
          <div>
            <p className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-faint">
              <Clock className="size-3.5" strokeWidth={1.75} aria-hidden /> Hours ({zoneLabel(l.timezone)})
            </p>
            <table className="w-full text-[13px]">
              <caption className="sr-only">Opening hours for {l.name}</caption>
              <tbody>
                {WEEK_ORDER.map((d) => {
                  const today = d === status.today;
                  const label = hoursLabel(l.hours[String(d)]);
                  return (
                    <tr key={d} className={cn(today && "text-fg")}>
                      <th scope="row" className={cn("py-1 pr-4 text-left font-normal", today ? "font-semibold text-fg" : "text-faint")}>
                        {WEEKDAY_NAMES[d].slice(0, 3)}
                        {today ? <span className="sr-only"> (today)</span> : null}
                      </th>
                      <td className={cn("tabular py-1 text-right", label === "Closed" ? "text-faint" : today ? "text-fg" : "text-fg/75")}>{label}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </article>
  );
}

function LocationsSection({ p, env }: { p: Props; env: SectionEnv }) {
  const locs = env.site.locations;
  if (!locs.length) return null;
  return (
    <section className="py-20 sm:py-28">
      <Container>
        <SectionHeader eyebrow={str(p.eyebrow)} title={str(p.title)} body={str(p.body)} action={<TextLink href="/locations">All locations</TextLink>} />
        <div className={cn("grid gap-px overflow-hidden border border-border bg-border", locs.length > 1 && "lg:grid-cols-2")}>
          {locs.map((l) => (
            <LocationCard key={l.id} l={l} site={env.site} embed />
          ))}
        </div>
      </Container>
    </section>
  );
}

/* ─────────────────────────────── CTA ─────────────────────────────── */

function CtaBand({ p, env }: { p: Props; env: SectionEnv }) {
  const primary = cta(p.primaryCta);
  const secondary = cta(p.secondaryCta);
  const secondaryHref = secondary ? resolveHref(secondary.href, env) : null;
  return (
    <section className="relative isolate overflow-hidden border-t border-border py-24 sm:py-32">
      <img src={str(p.image) ?? "/media/hero-car.jpg"} alt="" width={1920} height={1080} loading="lazy" className="absolute inset-0 -z-20 h-full w-full object-cover opacity-25" />
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-b from-bg via-bg/80 to-bg" />
      <Container className="flex flex-col items-start gap-10 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-3xl">
          <span aria-hidden className="mb-8 block h-0.5 w-16 bg-brand" />
          {str(p.title) ? <DisplayTitle title={str(p.title)!} className="text-5xl sm:text-6xl lg:text-7xl" /> : null}
          {str(p.body) ? <p className="mt-6 max-w-xl text-lg text-fg/75">{str(p.body)}</p> : null}
        </div>
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          {primary ? (
            <Cta href={resolveHref(primary.href, env) ?? "/quote"} arrow>
              {primary.label}
            </Cta>
          ) : null}
          {secondary && secondaryHref ? (
            secondaryHref.startsWith("tel:") ? (
              <PhoneLink href={secondaryHref} placement="cta" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-sm border border-white/25 bg-white/[0.04] px-6 font-display text-[15px] font-semibold uppercase tracking-[0.12em] text-fg backdrop-blur-sm transition-colors hover:border-white/60">
                <Phone className="size-4 text-brand" strokeWidth={1.75} aria-hidden />
                {secondary.label}
              </PhoneLink>
            ) : (
              <Cta href={secondaryHref} variant="secondary">
                {secondary.label}
              </Cta>
            )
          ) : null}
        </div>
      </Container>
    </section>
  );
}

/* ─────────────────────────────── rich text ─────────────────────────────── */

function RichText({ p, env }: { p: Props; env: SectionEnv }) {
  const body = str(p.body);
  const notice = str(p.notice);
  const pendingReview = Boolean(notice && env.page?.requiresLegalReview && !env.site.settings.policies.legalReviewedAt);
  const isLegal = env.page?.kind === "legal";
  const title = str(p.title);
  const showTitle = Boolean(title && title.toLowerCase() !== env.page?.title.toLowerCase());
  return (
    <section className={cn(isLegal ? "py-14 sm:py-20" : "py-20 sm:py-24")}>
      <Container className="max-w-3xl">
        {pendingReview ? (
          <div role="note" className="mb-10 flex gap-4 rounded-sm border border-warning/40 bg-warning-bg p-5">
            <ShieldAlert className="mt-0.5 size-5 shrink-0 text-warning" strokeWidth={1.75} aria-hidden />
            <div>
              <p className="font-display text-lg font-semibold uppercase tracking-[0.06em] text-warning">Draft — pending legal review</p>
              <p className="mt-1 text-sm text-fg/80">{notice}</p>
            </div>
          </div>
        ) : null}
        {showTitle ? <DisplayTitle title={title!} chrome={false} className="mb-8 text-4xl sm:text-5xl" /> : null}
        {body ? <Markdown source={body} headingOffset={1} /> : null}
      </Container>
    </section>
  );
}
