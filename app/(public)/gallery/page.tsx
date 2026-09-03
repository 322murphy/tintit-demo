import type { Metadata } from "next";
import { getDb, isDbConfigured } from "@/lib/db";
import { galleryItems } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export const metadata: Metadata = { title: "Gallery" };

export default async function Page() {
  const rows = isDbConfigured()
    ? await (await getDb()).select().from(galleryItems).where(eq(galleryItems.published, true))
    : [];
  return (
    <div className="mx-auto max-w-5xl px-4 py-16">
      <h1 className="text-4xl font-black">Gallery</h1>
      <p className="mt-3 text-white/60">Install photos are published from the CMS. Add images in Settings → Website.</p>
      <div className="mt-8 grid gap-4 md:grid-cols-3">
        {rows.map((item) => (
          <figure key={item.id} className="overflow-hidden rounded-xl border border-white/10">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={item.imagePath} alt={item.title} className="h-48 w-full object-cover" />
            <figcaption className="p-3 text-sm text-white/70">
              {item.title}
              {item.vehicle ? ` · ${item.vehicle}` : ""}
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}
