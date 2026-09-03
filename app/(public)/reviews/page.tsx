import type { Metadata } from "next";
import { getDb, isDbConfigured } from "@/lib/db";
import { reviewDisplay } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export const metadata: Metadata = { title: "Reviews" };

export default async function Page() {
  const rows = isDbConfigured()
    ? await (await getDb()).select().from(reviewDisplay).where(eq(reviewDisplay.published, true))
    : [];
  return (
    <div className="mx-auto max-w-4xl px-4 py-16">
      <h1 className="text-4xl font-black">Reviews</h1>
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        {rows.map((r) => (
          <blockquote key={r.id} className="rounded-xl border border-white/10 p-5">
            <p className="text-[#F5C400]">{"★".repeat(r.rating)}</p>
            <p className="mt-2">{r.body}</p>
            <footer className="mt-3 text-sm text-white/50">{r.author}</footer>
          </blockquote>
        ))}
      </div>
    </div>
  );
}
