import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Mail, MapPin, Phone } from "lucide-react";
import { getSite } from "@/components/site/data";
import { pageMetadata } from "@/components/site/seo";
import { JsonLd, breadcrumbLd } from "@/components/site/json-ld";
import { PhoneLink } from "@/components/site/phone-link";
import { Container, PageHero } from "@/components/site/ui";
import { INQUIRY_TOPICS, compactHours, locationAddress, openStatus } from "@/lib/services/site";
import { cn } from "@/lib/utils";
import { ContactForm } from "./contact-form";

export async function generateMetadata(): Promise<Metadata> {
  const site = await getSite();
  return pageMetadata(site, { title: "Contact Us", description: `Questions about window tint or film? Contact ${site.company.name} by phone, email or message.`, path: "/contact" });
}

export default async function ContactPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const site = await getSite();
  const sp = await searchParams;
  const topic = INQUIRY_TOPICS.find((t) => t.value === sp.topic)?.value ?? "automotive";

  return (
    <>
      <JsonLd data={breadcrumbLd([{ name: "Home", path: "/" }, { name: "Contact", path: "/contact" }])} />
      <PageHero eyebrow="Contact" title="Talk to a person" highlight="a person" breadcrumbs={[{ label: "Home", href: "/" }, { label: "Contact" }]} body="Send a message and the team will reply during business hours. For a price, the instant quote is the fastest route." />
      <section className="py-12 sm:py-16">
        <Container className="grid gap-12 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-7">
            <div className="rounded-sm border border-border bg-[#0e0e10] p-5 sm:p-8">
              <h2 className="mb-6 font-display text-3xl font-bold uppercase tracking-tight text-fg">Send a message</h2>
              <ContactForm
                topics={INQUIRY_TOPICS.map((t) => ({ value: t.value, label: t.label }))}
                locations={site.locations.map((l) => ({ id: l.id, name: l.name }))}
                defaultTopic={topic}
                companyName={site.company.name}
              />
            </div>
          </div>
          <aside className="space-y-8 lg:col-span-5">
            <Link href="/quote" className="group block rounded-sm border border-brand/40 bg-brand/[0.06] p-6 transition-colors hover:border-brand">
              <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-brand">Fastest</p>
              <p className="mt-2 flex items-center justify-between font-display text-2xl font-bold uppercase tracking-tight text-fg">
                Get an instant quote
                <ArrowRight className="size-5 transition-transform group-hover:translate-x-1" strokeWidth={1.75} aria-hidden />
              </p>
              <p className="mt-1 text-sm text-muted">Exact automotive pricing in about two minutes.</p>
            </Link>
            <div className="space-y-1">
              {site.phone ? (
                <PhoneLink href={site.phone.href} placement="contact" className="flex min-h-12 items-center gap-4 text-lg text-fg hover:text-brand">
                  <Phone className="size-5 text-brand" strokeWidth={1.75} aria-hidden />
                  <span className="tabular">{site.phone.display}</span>
                </PhoneLink>
              ) : null}
              {site.company.email ? (
                <a href={`mailto:${site.company.email}`} className="flex min-h-12 items-center gap-4 text-lg text-fg/90 hover:text-fg">
                  <Mail className="size-5 text-brand" strokeWidth={1.75} aria-hidden />
                  {site.company.email}
                </a>
              ) : null}
            </div>
            <div className="divide-y divide-border border-y border-border">
              {site.locations.map((l) => {
                const addr = locationAddress(l);
                const s = openStatus(l.hours, l.timezone);
                return (
                  <div key={l.id} className="py-6">
                    <div className="flex items-center justify-between gap-3">
                      <Link href={`/locations/${l.slug}`} className="font-display text-xl font-semibold uppercase tracking-[0.04em] text-fg hover:text-brand">
                        {l.name}
                      </Link>
                      <span className={cn("inline-flex items-center gap-2 text-xs", s.open ? "text-success" : "text-muted")}>
                        <span aria-hidden className={cn("size-1.5 rounded-full", s.open ? "bg-success" : "bg-faint")} />
                        {s.label}
                      </span>
                    </div>
                    {addr.full ? (
                      <p className="mt-3 flex gap-3 text-sm text-muted">
                        <MapPin className="mt-0.5 size-4 shrink-0 text-faint" strokeWidth={1.75} aria-hidden />
                        {addr.full}
                      </p>
                    ) : null}
                    <dl className="mt-3 space-y-1 text-[13px]">
                      {compactHours(l.hours).map((h) => (
                        <div key={h.days} className="flex justify-between gap-4">
                          <dt className="text-faint">{h.days}</dt>
                          <dd className="tabular text-fg/80">{h.label}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                );
              })}
            </div>
          </aside>
        </Container>
      </section>
    </>
  );
}
