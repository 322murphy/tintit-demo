import type { Metadata } from "next";
import { getDb, isDbConfigured } from "@/lib/db";
import { faqs } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { JsonLd } from "@/components/site/chrome";

export const metadata: Metadata = { title: "FAQ" };

export default async function Page() {
  const rows = isDbConfigured()
    ? await (await getDb()).select().from(faqs).where(eq(faqs.published, true))
    : [];
  return (
    <div className="mx-auto max-w-3xl px-4 py-16">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: rows.map((f) => ({
            "@type": "Question",
            name: f.question,
            acceptedAnswer: { "@type": "Answer", text: f.answer },
          })),
        }}
      />
      <h1 className="text-4xl font-black">FAQ</h1>
      <div className="mt-8 space-y-3">
        {rows.map((f) => (
          <details key={f.id} className="rounded-lg border border-white/10 p-4">
            <summary className="cursor-pointer font-semibold">{f.question}</summary>
            <p className="mt-2 text-white/70">{f.answer}</p>
          </details>
        ))}
        {!rows.length ? <p className="text-white/60">FAQs are managed in Settings → Website CMS after the database is seeded.</p> : null}
      </div>
    </div>
  );
}
