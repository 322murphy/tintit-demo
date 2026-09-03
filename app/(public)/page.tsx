import Link from "next/link";
import { JsonLd } from "@/components/site/chrome";
import { getCompanySettings } from "@/lib/settings";
import { isDbConfigured } from "@/lib/db";
import { getDb } from "@/lib/db";
import { faqs, reviewDisplay } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export default async function HomePage() {
  const company = isDbConfigured() ? await getCompanySettings().catch(() => null) : null;
  const reviews = isDbConfigured()
    ? await (await getDb()).select().from(reviewDisplay).where(eq(reviewDisplay.published, true)).catch(() => [])
    : [];
  const faqRows = isDbConfigured()
    ? await (await getDb()).select().from(faqs).where(eq(faqs.published, true)).catch(() => [])
    : [];

  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "AutomotiveBusiness",
          name: company?.name ?? "TINT it",
          telephone: company?.phone || undefined,
          url: process.env.NEXT_PUBLIC_APP_URL,
          image: "/brand/tint-it-logo.png",
          priceRange: "$$",
        }}
      />
      <section className="relative overflow-hidden px-4 py-20 md:py-28">
        <div className="mx-auto grid max-w-6xl gap-10 md:grid-cols-2 md:items-center">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-[#F5C400]">Automotive film studio</p>
            <h1 className="mt-4 text-4xl font-black leading-tight md:text-6xl">
              Heat down. Privacy up. Shop looks factory.
            </h1>
            <p className="mt-5 max-w-xl text-lg text-white/70">
              Instant pricing, real appointment availability, and a job that is tracked from check-in to warranty — without making you repeat yourself.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/quote" className="rounded-md bg-[#F5C400] px-5 py-3 text-sm font-bold text-black">
                Get instant quote
              </Link>
              <Link href="/booking" className="rounded-md border border-white/20 px-5 py-3 text-sm font-bold">
                Book appointment
              </Link>
              {company?.phone ? (
                <a href={`tel:${company.phone}`} className="rounded-md px-5 py-3 text-sm font-bold text-[#F5C400]">
                  Call now
                </a>
              ) : null}
            </div>
          </div>
          <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#1a1a1a] to-black p-8">
            <p className="text-sm text-white/60">Typical ceramic full vehicle</p>
            <p className="mt-2 text-5xl font-black text-[#F5C400]">From $349</p>
            <p className="mt-4 text-white/70">Sedans, trucks, SUVs. Windshield and removal priced in the quote engine — editable by the owner, never hardcoded in the UI.</p>
            <Link href="/packages" className="mt-6 inline-block text-sm font-semibold text-[#F5C400]">
              See packages →
            </Link>
          </div>
        </div>
      </section>
      <section className="border-t border-white/10 px-4 py-16">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-3">
          {[
            ["Automotive", "Full vehicle, rear, windshield, sunroof.", "/automotive"],
            ["Ceramic", "High-heat rejection, color-stable film.", "/ceramic"],
            ["Commercial / Home", "Storefronts, offices, and residences.", "/commercial"],
          ].map(([title, body, href]) => (
            <Link key={href} href={href} className="rounded-xl border border-white/10 bg-[#121212] p-6 hover:border-[#F5C400]/40">
              <h2 className="text-xl font-bold">{title}</h2>
              <p className="mt-2 text-white/60">{body}</p>
            </Link>
          ))}
        </div>
      </section>
      <section className="px-4 py-16">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-3xl font-black">Customers</h2>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {reviews.length
              ? reviews.map((r) => (
                  <blockquote key={r.id} className="rounded-xl border border-white/10 p-5">
                    <p className="text-[#F5C400]">{"★".repeat(r.rating)}</p>
                    <p className="mt-2 text-white/80">{r.body}</p>
                    <footer className="mt-3 text-sm text-white/50">{r.author}</footer>
                  </blockquote>
                ))
              : ["Precision install.", "Easy booking.", "Warranty in the portal."].map((t) => (
                  <div key={t} className="rounded-xl border border-white/10 p-5 text-white/70">
                    {t}
                  </div>
                ))}
          </div>
        </div>
      </section>
      {faqRows.length ? (
        <section className="border-t border-white/10 px-4 py-16">
          <div className="mx-auto max-w-3xl">
            <h2 className="text-3xl font-black">FAQ</h2>
            <JsonLd
              data={{
                "@context": "https://schema.org",
                "@type": "FAQPage",
                mainEntity: faqRows.map((f) => ({
                  "@type": "Question",
                  name: f.question,
                  acceptedAnswer: { "@type": "Answer", text: f.answer },
                })),
              }}
            />
            <div className="mt-6 space-y-4">
              {faqRows.map((f) => (
                <details key={f.id} className="rounded-lg border border-white/10 p-4">
                  <summary className="cursor-pointer font-semibold">{f.question}</summary>
                  <p className="mt-2 text-white/70">{f.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      ) : null}
    </>
  );
}
