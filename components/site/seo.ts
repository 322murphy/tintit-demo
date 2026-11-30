import type { Metadata } from "next";
import type { CmsSection } from "@/lib/db/schema";
import type { SiteContext } from "./data";

export const DEFAULT_OG_IMAGE = "/media/hero-car.jpg";

export function heroImageOf(sections: CmsSection[] | null | undefined) {
  const hero = sections?.find((s) => s.type === "hero");
  const img = hero?.props?.image;
  return typeof img === "string" && img ? img : null;
}

/** Metadata with an absolute title (CMS titles usually already carry the brand), canonical URL and OpenGraph image. */
export function pageMetadata(site: SiteContext, input: { title: string; description?: string | null; path: string; image?: string | null; noindex?: boolean }): Metadata {
  const brand = site.company.name;
  const title = input.title.includes(brand) ? input.title : `${input.title} | ${brand}`;
  const description = input.description || site.company.tagline || undefined;
  const image = input.image || DEFAULT_OG_IMAGE;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: input.path },
    openGraph: { title, description, url: input.path, siteName: brand, type: "website", images: [{ url: image, width: 1200, height: 630 }] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
    robots: input.noindex ? { index: false, follow: false } : undefined,
  };
}
