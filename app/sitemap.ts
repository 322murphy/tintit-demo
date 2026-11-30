import type { MetadataRoute } from "next";
import { getDb } from "@/lib/db";
import { getLocations, getPublicOrg } from "@/lib/services/core";
import { getFeatureFlags, listPublishedPosts, listPublishedServiceAreas, publishedPageSlugs, serviceBySlug } from "@/lib/services/site";

export const dynamic = "force-dynamic";

const base = () => (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const db = await getDb();
  const org = await getPublicOrg(db);
  const flags = await getFeatureFlags(db, org.id);
  const now = new Date();
  const url = (path: string) => `${base()}${path}`;

  const statics = ["/", "/quote", "/book", "/films", "/pricing", "/gallery", "/reviews", "/faq", "/blog", "/contact", "/locations", ...(flags.visualizer !== false ? ["/visualizer"] : [])];
  const entries: MetadataRoute.Sitemap = statics.map((p) => ({ url: url(p), lastModified: now, changeFrequency: p === "/" ? "weekly" : "monthly", priority: p === "/" ? 1 : p === "/quote" ? 0.9 : 0.7 }));

  for (const page of await publishedPageSlugs(db, org.id)) {
    if (page.slug === "home") continue;
    if (page.kind === "service") {
      const svc = await serviceBySlug(db, org.id, page.slug);
      if (svc && !svc.isEnabled) continue;
    }
    entries.push({ url: url(`/${page.slug}`), lastModified: page.updatedAt, changeFrequency: "monthly", priority: page.kind === "service" ? 0.8 : page.kind === "legal" ? 0.2 : 0.5 });
  }
  for (const post of await listPublishedPosts(db, org.id)) entries.push({ url: url(`/blog/${post.slug}`), lastModified: post.updatedAt, changeFrequency: "yearly", priority: 0.5 });
  for (const l of await getLocations(db, org.id, { activeOnly: true })) entries.push({ url: url(`/locations/${l.slug}`), lastModified: l.updatedAt, changeFrequency: "monthly", priority: 0.7 });
  for (const a of await listPublishedServiceAreas(db, org.id)) entries.push({ url: url(`/service-areas/${a.slug}`), lastModified: now, changeFrequency: "monthly", priority: 0.6 });
  return entries;
}
