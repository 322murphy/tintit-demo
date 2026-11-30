import "server-only";
import { cache } from "react";
import { getDb } from "@/lib/db";
import { getLocations, getPublicOrg } from "@/lib/services/core";
import { getSettings } from "@/lib/settings";
import { getActiveAnnouncement, getFeatureFlags, listNavPages, publishedPageSlugs } from "@/lib/services/site";
import { formatPhone } from "@/lib/utils";

/** Per-request site context shared by the layout, pages and sections. */
export const getSite = cache(async () => {
  const db = await getDb();
  const org = await getPublicOrg(db);
  const settings = await getSettings(db, org.id);
  const locations = await getLocations(db, org.id, { activeOnly: true });
  const flags = await getFeatureFlags(db, org.id);
  const navPages = await listNavPages(db, org.id);
  const published = new Set((await publishedPageSlugs(db, org.id)).map((p) => p.slug));
  const announcement = await getActiveAnnouncement(db, org.id);
  const phone = settings.company.phone || locations.find((l) => l.phone)?.phone || "";
  return {
    db,
    org,
    settings,
    locations,
    flags,
    navPages,
    published,
    announcement,
    company: settings.company,
    phone: phone ? { display: formatPhone(phone), href: `tel:${phone.replace(/[^\d+]/g, "")}` } : null,
  };
});

export type SiteContext = Awaited<ReturnType<typeof getSite>>;

export function siteUrl(path = "/") {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}
