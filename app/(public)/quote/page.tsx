import type { Metadata } from "next";
import { QuoteWizard } from "@/components/quote/quote-wizard";
import { getDb, isDbConfigured } from "@/lib/db";
import { packages, quotes } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export const metadata: Metadata = { title: "Instant Quote" };

export default async function QuotePage({
  searchParams,
}: {
  searchParams: Promise<{ resume?: string }>;
}) {
  const { resume } = await searchParams;
  const pkgs = isDbConfigured()
    ? await (await getDb()).select().from(packages)
    : [
        { slug: "standard", name: "Standard" },
        { slug: "ceramic", name: "Ceramic" },
        { slug: "premium-ceramic", name: "Premium Ceramic" },
      ];
  let resumeQuote;
  if (resume && isDbConfigured()) {
    const [row] = await (await getDb()).select().from(quotes).where(eq(quotes.resumeToken, resume)).limit(1);
    resumeQuote = row;
  }
  return (
    <div className="mx-auto max-w-5xl px-4 py-16">
      <h1 className="text-4xl font-black">Instant quote</h1>
      <p className="mt-2 text-white/60">Vehicle, film, and add-ons — priced from live admin rules.</p>
      <div className="mt-10">
        <QuoteWizard
          packages={pkgs.map((p) => ({ slug: p.slug, name: p.name }))}
          resume={
            resumeQuote
              ? {
                  quoteId: resumeQuote.id,
                  year: resumeQuote.year,
                  make: resumeQuote.make,
                  model: resumeQuote.model,
                  vehicleType: resumeQuote.vehicleType,
                }
              : undefined
          }
        />
      </div>
    </div>
  );
}
