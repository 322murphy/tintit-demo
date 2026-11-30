import "server-only";
import { and, desc, eq, ilike, ne, or, sql } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import { blogPosts, cmsPages, galleryItems, mediaAssets, redirects, serviceAreas, testimonials, tintLawGuidance, type CmsSection } from "@/lib/db/schema";
import { getSetting } from "@/lib/settings";
import { badRequest, notFound } from "@/lib/errors";
import { slugify } from "@/lib/utils";
import { sanitizeSections, sectionDef } from "@/components/cms/section-library";
import { audit } from "./core";
import type { Actor } from "./settings-admin";

/* ─────────────────────────────── Slugs & routes ─────────────────────────────── */

/** First path segments owned by the application; CMS pages and redirects may not claim them. */
export const RESERVED_SEGMENTS = [
  "admin", "api", "_next", "installer", "portal", "partner", "login", "logout", "e", "i", "b", "w", "pay", "quote", "book", "visualizer",
  "blog", "gallery", "faq", "faqs", "contact", "locations", "services", "service-areas", "tint-laws", "reviews", "films", "pricing", "media", "brand", "sitemap.xml", "robots.txt", "manifest.webmanifest",
  "unsubscribe", "review", "feedback", "icon.png", "apple-icon.png", "favicon.ico",
];

export function validatePageSlug(raw: string) {
  const slug = slugify(raw);
  if (!slug) throw badRequest("Enter a URL slug.", { slug: "Required" });
  if (RESERVED_SEGMENTS.includes(slug)) throw badRequest(`“/${slug}” is used by the app. Choose another slug.`, { slug: "Reserved by the app" });
  return slug;
}

export function pagePath(slug: string) {
  return slug === "home" ? "/" : `/${slug}`;
}

/* ─────────────────────────────── Pages ─────────────────────────────── */

async function loadPage(db: DbOrTx, orgId: string, id: string) {
  const [page] = await db.select().from(cmsPages).where(and(eq(cmsPages.id, id), eq(cmsPages.orgId, orgId))).limit(1);
  if (!page) throw notFound("Page");
  return page;
}

function starterSections(title: string): CmsSection[] {
  const hero = sectionDef("hero")!;
  const text = sectionDef("richText")!;
  return [
    { id: "s1", type: "hero", props: { ...hero.defaults, title, subtitle: "", image: "" } },
    { id: "s2", type: "richText", props: { ...text.defaults, title: "", body: "Write your page content here." } },
  ];
}

export async function createPage(db: DbOrTx, actor: Actor, input: { title: string; slug: string }) {
  const slug = validatePageSlug(input.slug || input.title);
  const [dupe] = await db.select({ id: cmsPages.id }).from(cmsPages).where(and(eq(cmsPages.orgId, actor.orgId), eq(cmsPages.slug, slug))).limit(1);
  if (dupe) throw badRequest("Another page already uses that slug.", { slug: "Already in use" });
  const company = await getSetting(db, actor.orgId, "company");
  const [page] = await db
    .insert(cmsPages)
    .values({ orgId: actor.orgId, slug, title: input.title, kind: "custom", status: "draft", seoTitle: `${input.title} | ${company.name}`, sections: [], draftSections: starterSections(input.title), updatedBy: actor.userId })
    .returning();
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "cms.page.create", entityType: "cms_page", entityId: page.id, summary: `Page “${input.title}” created`, after: { slug } });
  return page;
}

export async function savePageMeta(
  db: DbOrTx,
  actor: Actor,
  id: string,
  input: { title: string; slug?: string | null; seoTitle: string | null; seoDescription: string | null; ogImage: string | null; showInNav: boolean; navLabel: string | null; navPosition: number },
) {
  const page = await loadPage(db, actor.orgId, id);
  let slug = page.slug;
  if (input.slug && input.slug !== page.slug) {
    if (page.kind !== "custom") throw badRequest("Only custom pages can change their URL.", { slug: "Fixed for this page type" });
    slug = validatePageSlug(input.slug);
    const [dupe] = await db.select({ id: cmsPages.id }).from(cmsPages).where(and(eq(cmsPages.orgId, actor.orgId), eq(cmsPages.slug, slug), ne(cmsPages.id, id))).limit(1);
    if (dupe) throw badRequest("Another page already uses that slug.", { slug: "Already in use" });
  }
  const values = { title: input.title, slug, seoTitle: input.seoTitle, seoDescription: input.seoDescription, ogImage: input.ogImage, showInNav: input.showInNav, navLabel: input.navLabel, navPosition: input.navPosition, updatedBy: actor.userId, updatedAt: new Date() };
  await db.update(cmsPages).set(values).where(eq(cmsPages.id, id));
  if (slug !== page.slug && page.status === "published") {
    await db
      .insert(redirects)
      .values({ orgId: actor.orgId, fromPath: `/${page.slug}`, toPath: `/${slug}`, statusCode: 301 })
      .onConflictDoUpdate({ target: [redirects.orgId, redirects.fromPath], set: { toPath: `/${slug}`, isActive: true } });
  }
  await audit(db, {
    orgId: actor.orgId,
    userId: actor.userId,
    action: "cms.page.update",
    entityType: "cms_page",
    entityId: id,
    summary: `Page settings saved for “${input.title}”`,
    before: { title: page.title, slug: page.slug, seoTitle: page.seoTitle, seoDescription: page.seoDescription, ogImage: page.ogImage, showInNav: page.showInNav, navLabel: page.navLabel, navPosition: page.navPosition },
    after: values,
  });
  return { slugChanged: slug !== page.slug, slug };
}

export async function saveDraftSections(db: DbOrTx, actor: Actor, id: string, raw: unknown) {
  const page = await loadPage(db, actor.orgId, id);
  const { sections, errors } = sanitizeSections(raw);
  if (errors.length) throw badRequest(errors.slice(0, 4).join(" "));
  await db.update(cmsPages).set({ draftSections: sections, updatedBy: actor.userId, updatedAt: new Date() }).where(eq(cmsPages.id, id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "cms.page.draft", entityType: "cms_page", entityId: id, summary: `Draft saved for “${page.title}” (${sections.length} sections)`, before: page.draftSections ?? page.sections, after: sections });
  return sections;
}

export async function publishPage(db: DbOrTx, actor: Actor, id: string) {
  const page = await loadPage(db, actor.orgId, id);
  const source = page.draftSections ?? page.sections;
  const { sections, errors } = sanitizeSections(source);
  if (errors.length) throw badRequest(`Fix the draft before publishing: ${errors.slice(0, 3).join(" ")}`);
  if (!sections.length) throw badRequest("Add at least one section before publishing.");
  const now = new Date();
  await db.update(cmsPages).set({ sections, draftSections: null, status: "published", publishedAt: now, updatedBy: actor.userId, updatedAt: now }).where(eq(cmsPages.id, id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "cms.page.publish", entityType: "cms_page", entityId: id, summary: `Published “${page.title}”${page.requiresLegalReview ? " (legal page)" : ""}`, before: { status: page.status, sections: page.sections }, after: { status: "published", sections } });
}

export async function unpublishPage(db: DbOrTx, actor: Actor, id: string) {
  const page = await loadPage(db, actor.orgId, id);
  if (page.slug === "home") throw badRequest("The home page cannot be unpublished.");
  await db.update(cmsPages).set({ status: "draft", updatedBy: actor.userId, updatedAt: new Date() }).where(eq(cmsPages.id, id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "cms.page.unpublish", entityType: "cms_page", entityId: id, summary: `Unpublished “${page.title}”`, before: { status: page.status }, after: { status: "draft" } });
}

export async function discardDraft(db: DbOrTx, actor: Actor, id: string) {
  const page = await loadPage(db, actor.orgId, id);
  await db.update(cmsPages).set({ draftSections: null, updatedBy: actor.userId, updatedAt: new Date() }).where(eq(cmsPages.id, id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "cms.page.discard_draft", entityType: "cms_page", entityId: id, summary: `Discarded draft of “${page.title}”`, before: page.draftSections });
}

export async function deletePage(db: DbOrTx, actor: Actor, id: string) {
  const page = await loadPage(db, actor.orgId, id);
  if (page.kind !== "custom") throw badRequest("Only custom pages can be deleted. Unpublish system pages instead.");
  await db.delete(cmsPages).where(eq(cmsPages.id, id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "cms.page.delete", entityType: "cms_page", entityId: id, summary: `Deleted page “${page.title}”`, before: page });
}

/* ─────────────────────────────── Media ─────────────────────────────── */

export async function listMediaOptions(db: DbOrTx, orgId: string) {
  const rows = await db.select({ id: mediaAssets.id, url: mediaAssets.url, alt: mediaAssets.alt, folder: mediaAssets.folder }).from(mediaAssets).where(eq(mediaAssets.orgId, orgId)).orderBy(desc(mediaAssets.createdAt)).limit(300);
  return rows;
}

/** Where a media URL is referenced (pages, drafts, gallery, blog, branding). */
export async function mediaUsage(db: DbOrTx, orgId: string, url: string) {
  const like = `%${url.replace(/[%_]/g, (c) => `\\${c}`)}%`;
  const used: string[] = [];
  const pages = await db
    .select({ title: cmsPages.title })
    .from(cmsPages)
    .where(and(eq(cmsPages.orgId, orgId), or(sql`${cmsPages.sections}::text ilike ${like}`, sql`coalesce(${cmsPages.draftSections}::text, '') ilike ${like}`, eq(cmsPages.ogImage, url))));
  for (const p of pages) used.push(`Page: ${p.title}`);
  const gallery = await db.select({ title: galleryItems.title }).from(galleryItems).where(and(eq(galleryItems.orgId, orgId), or(eq(galleryItems.imageUrl, url), eq(galleryItems.beforeImageUrl, url))));
  for (const g of gallery) used.push(`Gallery: ${g.title}`);
  const posts = await db.select({ title: blogPosts.title }).from(blogPosts).where(and(eq(blogPosts.orgId, orgId), or(eq(blogPosts.coverImage, url), ilike(blogPosts.body, like))));
  for (const b of posts) used.push(`Blog: ${b.title}`);
  const company = await getSetting(db, orgId, "company");
  if (company.logoUrl === url) used.push("Branding: logo");
  if (company.faviconUrl === url) used.push("Branding: favicon");
  return used;
}

export async function deleteMedia(db: DbOrTx, actor: Actor, id: string) {
  const [m] = await db.select().from(mediaAssets).where(and(eq(mediaAssets.id, id), eq(mediaAssets.orgId, actor.orgId))).limit(1);
  if (!m) throw notFound("Image");
  const used = await mediaUsage(db, actor.orgId, m.url);
  if (used.length) throw badRequest(`This image is still used — ${used.slice(0, 3).join("; ")}${used.length > 3 ? "…" : ""}. Replace it there first.`);
  await db.delete(mediaAssets).where(eq(mediaAssets.id, id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "cms.media.delete", entityType: "media_asset", entityId: id, summary: `Deleted image ${m.filename.split("|")[0]}`, before: { url: m.url, alt: m.alt, folder: m.folder } });
}

/* ─────────────────────────────── Rules ─────────────────────────────── */

const BLOCKED_REDIRECT_PREFIXES = ["/admin", "/api", "/_next", "/installer", "/portal", "/partner", "/login", "/e/", "/i/", "/b/", "/w/", "/pay", "/media/", "/brand/"];

export function validateRedirect(input: { fromPath: string; toPath: string }) {
  const from = input.fromPath.trim().replace(/\/+$/, "") || "/";
  const to = input.toPath.trim();
  if (!from.startsWith("/")) throw badRequest("The old path must start with “/”.", { fromPath: "Start with /" });
  if (from === "/") throw badRequest("The home page cannot be redirected.", { fromPath: "Not allowed" });
  if (/\s|\?|#/.test(from)) throw badRequest("Use a plain path without spaces, query strings or anchors.", { fromPath: "Plain path only" });
  if (BLOCKED_REDIRECT_PREFIXES.some((p) => from === p.replace(/\/$/, "") || from.startsWith(p.endsWith("/") ? p : `${p}/`) || from === p)) throw badRequest("That path belongs to the app and cannot be redirected.", { fromPath: "Reserved app route" });
  if (!(to.startsWith("/") || /^https:\/\//.test(to))) throw badRequest("The destination must be a path (/…) or an https:// URL.", { toPath: "Path or https URL" });
  if (to === from) throw badRequest("A redirect cannot point to itself.", { toPath: "Same as the old path" });
  return { fromPath: from, toPath: to };
}

export const SERVICE_AREA_MIN_CHARS = 300;

export function assertServiceAreaPublishable(description: string | null | undefined) {
  const len = (description ?? "").trim().length;
  if (len < SERVICE_AREA_MIN_CHARS) throw badRequest(`Publishing needs at least ${SERVICE_AREA_MIN_CHARS} characters of unique description (currently ${len}).`, { description: `${len}/${SERVICE_AREA_MIN_CHARS} characters` });
}

export async function assertUniqueAreaDescription(db: DbOrTx, orgId: string, id: string | null, description: string) {
  const others = await db.select({ name: serviceAreas.name, description: serviceAreas.description }).from(serviceAreas).where(and(eq(serviceAreas.orgId, orgId), id ? ne(serviceAreas.id, id) : undefined));
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const clash = others.find((o) => o.description && norm(o.description) === norm(description));
  if (clash) throw badRequest(`This description duplicates the “${clash.name}” page. Each area needs unique content.`, { description: "Duplicate of another area" });
}

export function assertGuidancePublishable(g: { sourceUrl: string | null; effectiveOn: string | null; verifiedBy: string | null }) {
  const missing: Record<string, string> = {};
  if (!g.sourceUrl) missing.sourceUrl = "Required to publish";
  if (!g.effectiveOn) missing.effectiveOn = "Required to publish";
  if (!g.verifiedBy) missing.verifiedBy = "Required to publish";
  if (Object.keys(missing).length) throw badRequest("Publishing tint guidance requires a source URL, an effective date and the name of the person who verified it.", missing);
}

export async function guidanceForEdit(db: DbOrTx, orgId: string, id: string) {
  const [g] = await db.select().from(tintLawGuidance).where(and(eq(tintLawGuidance.id, id), eq(tintLawGuidance.orgId, orgId))).limit(1);
  if (!g) throw notFound("Guidance");
  return g;
}

/** Testimonials must trace to a real customer/job or a public source URL. */
export function testimonialRules(input: { source: string; sourceUrl: string | null; customerId: string | null; jobId: string | null; isVerified: boolean }) {
  if (!input.source) throw badRequest("Choose where this testimonial came from.", { source: "Required" });
  if (input.source === "sample") throw badRequest("Sample testimonials cannot be created — add real customer feedback.", { source: "Not allowed" });
  if (!input.customerId && !input.sourceUrl) throw badRequest("Link the testimonial to a customer or provide the URL where it was published.", { customerId: "Customer or source URL required", sourceUrl: "Customer or source URL required" });
  const verifiable = Boolean(input.customerId || input.jobId || input.sourceUrl);
  return { isVerified: input.isVerified && verifiable };
}

export async function approveTestimonial(db: DbOrTx, actor: Actor, id: string, status: "approved" | "hidden" | "pending") {
  const [row] = await db.select().from(testimonials).where(and(eq(testimonials.id, id), eq(testimonials.orgId, actor.orgId))).limit(1);
  if (!row) throw notFound("Testimonial");
  await db
    .update(testimonials)
    .set({ status, approvedBy: status === "approved" ? actor.userId : null, approvedAt: status === "approved" ? new Date() : null })
    .where(eq(testimonials.id, id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: `cms.testimonial.${status}`, entityType: "testimonial", entityId: id, summary: `Testimonial by ${row.authorName} → ${status}`, before: { status: row.status }, after: { status } });
}