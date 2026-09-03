import Link from "next/link";
import type { Metadata } from "next";
import { getDb, isDbConfigured } from "@/lib/db";
import { cmsPages } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { JsonLd } from "@/components/site/chrome";

const COPY: Record<string, { title: string; description: string; body: string }> = {
  automotive: {
    title: "Automotive Window Tint",
    description: "Full vehicle, rear, windshield, and sunroof film with instant quoting.",
    body: "Every automotive job starts with vehicle class, film package, and coverage. Pricing is owned in settings — not hardcoded. Quote once; the same vehicle and package flow into booking, work order, invoice, and warranty.",
  },
  residential: {
    title: "Residential Window Tint",
    description: "Home window film for heat, glare, fading, and privacy.",
    body: "Residential film is quoted from the same catalog the shop uses for cars. Capture the lead once, follow up automatically, and schedule when you are ready.",
  },
  commercial: {
    title: "Commercial Window Tint",
    description: "Storefront and office film for comfort and branding.",
    body: "Commercial work uses the same CRM, deposits, and job checklists so multi-window jobs stay tracked from estimate to warranty.",
  },
  ceramic: {
    title: "Ceramic Tint",
    description: "High heat rejection without the metallic look.",
    body: "Ceramic packages (and premium ceramic) are defined in admin. IR rejection stays high while the install still looks factory.",
  },
  packages: {
    title: "Tint Packages",
    description: "Standard, ceramic, and premium ceramic — owner-editable prices.",
    body: "Standard dyed, ceramic, and premium ceramic packages. Vehicle class changes the price. Add windshield, visor strip, sunroof, panoramic roof, or removal in the quote engine.",
  },
  windshield: {
    title: "Windshield Tint",
    description: "Windshield ceramic and visor strips where legal.",
    body: "Windshield and strip are add-ons in the pricing engine so they never get forgotten on the work order.",
  },
  about: {
    title: "About TINT it",
    description: "A tint shop that runs on exceptions, not paperwork.",
    body: "Humans handle install, quality, and the conversations that matter. Software captures the lead, follows up, books the bay, collects the deposit, reminds the customer, and issues the warranty.",
  },
  financing: {
    title: "Financing",
    description: "Ask about options for larger residential and commercial jobs.",
    body: "Financing partners can be listed here from the CMS. Deposits and remaining balances are still collected through the payment settings you configure.",
  },
};

export async function generateMetadata(): Promise<Metadata> {
  return { title: "Service" };
}

export function ServiceView({
  slug,
}: {
  slug: keyof typeof COPY;
}) {
  const content = COPY[slug];
  return (
    <article className="mx-auto max-w-3xl px-4 py-16">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Service",
          name: content.title,
          description: content.description,
          provider: { "@type": "AutomotiveBusiness", name: "TINT it" },
        }}
      />
      <p className="text-sm font-semibold uppercase tracking-[0.2em] text-[#F5C400]">TINT it</p>
      <h1 className="mt-3 text-4xl font-black">{content.title}</h1>
      <p className="mt-4 text-lg text-white/70">{content.body}</p>
      <div className="mt-8 flex gap-3">
        <Link href="/quote" className="rounded-md bg-[#F5C400] px-4 py-2 font-bold text-black">
          Get instant quote
        </Link>
        <Link href="/booking" className="rounded-md border border-white/20 px-4 py-2 font-bold">
          Book appointment
        </Link>
      </div>
    </article>
  );
}

export async function CmsHeadline(slug: string, fallback: string) {
  if (!isDbConfigured()) return fallback;
  const [page] = await (await getDb()).select().from(cmsPages).where(eq(cmsPages.slug, slug)).limit(1);
  const body = page?.body as { headline?: string } | undefined;
  return body?.headline || page?.title || fallback;
}
