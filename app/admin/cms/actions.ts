"use server";

import { revalidatePath } from "next/cache";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { announcements, blogPosts, cmsPages, customers, faqs, galleryItems, redirects, serviceAreas, testimonials, tintLawGuidance, locations } from "@/lib/db/schema";
import { staffAction } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { audit } from "@/lib/services/core";
import { saveMedia } from "@/lib/services/files";
import { getSetting } from "@/lib/settings";
import { badRequest, notFound } from "@/lib/errors";
import { slugify } from "@/lib/utils";
import {
  approveTestimonial,
  assertGuidancePublishable,
  assertServiceAreaPublishable,
  assertUniqueAreaDescription,
  createPage,
  deleteMedia,
  deletePage,
  discardDraft,
  publishPage,
  RESERVED_SEGMENTS,
  saveDraftSections,
  savePageMeta,
  testimonialRules,
  unpublishPage,
  validateRedirect,
} from "@/lib/services/cms";
import { localInputToUtc, zUrlOrPath } from "@/lib/services/settings-admin";

function refresh(path?: string) {
  revalidatePath("/admin/cms", "layout");
  if (path) revalidatePath(path);
  revalidatePath("/", "layout");
}

const optUrl = () => z.string().trim().max(500).refine((v) => !v || /^https?:\/\//.test(v), "Use a full https:// URL").default("");

/* ─────────────────────────────── Pages ─────────────────────────────── */

export async function createPageAction(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ title: zf.req("Title", 120), slug: z.string().trim().max(80).default("") }), form, async (i) => {
    const ctx = await staffAction("cms.create");
    const db = await getDb();
    const page = await createPage(db, ctx, i);
    refresh();
    return { message: "Page created.", data: { id: page.id } };
  });
}

export async function savePageMetaAction(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({
      id: zf.uuid(),
      title: zf.req("Title", 120),
      slug: z.string().trim().max(80).optional(),
      seoTitle: zf.optStr(120),
      seoDescription: zf.optStr(320),
      ogImage: zUrlOrPath(),
      showInNav: zf.bool(),
      navLabel: zf.optStr(40),
      navPosition: zf.int(0, 999),
    }),
    form,
    async (i) => {
      const ctx = await staffAction("cms.update");
      const db = await getDb();
      const r = await savePageMeta(db, ctx, i.id, { ...i, ogImage: i.ogImage || null });
      refresh(`/admin/cms/pages/${i.id}`);
      return { message: r.slugChanged ? `Saved. The page moved to /${r.slug}; a 301 redirect from the old URL was added.` : "Page settings saved." };
    },
  );
}

export async function saveDraftAction(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid(), sections: z.string().max(400_000) }), form, async ({ id, sections }) => {
    const ctx = await staffAction("cms.update");
    let parsed: unknown;
    try {
      parsed = JSON.parse(sections);
    } catch {
      throw badRequest("The page sections could not be read. Reload and try again.");
    }
    const db = await getDb();
    const saved = await saveDraftSections(db, ctx, id, parsed);
    refresh(`/admin/cms/pages/${id}`);
    return { message: `Draft saved (${saved.length} sections). Preview it, then publish when ready.` };
  });
}

export async function publishPageAction(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("cms.approve");
    const db = await getDb();
    await publishPage(db, ctx, id);
    refresh(`/admin/cms/pages/${id}`);
    return { message: "Published. The live page now shows this version." };
  });
}

export async function unpublishPageAction(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("cms.approve");
    const db = await getDb();
    await unpublishPage(db, ctx, id);
    refresh(`/admin/cms/pages/${id}`);
    return { message: "Unpublished. Visitors now get a 404 for this page." };
  });
}

export async function discardDraftAction(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("cms.update");
    const db = await getDb();
    await discardDraft(db, ctx, id);
    refresh(`/admin/cms/pages/${id}`);
    return { message: "Draft discarded." };
  });
}

export async function deletePageAction(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("cms.delete");
    const db = await getDb();
    await deletePage(db, ctx, id);
    refresh();
    return { message: "Page deleted." };
  });
}

export async function saveNavItem(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid(), title: zf.req("Title", 120), showInNav: zf.bool(), navLabel: zf.optStr(40), navPosition: zf.int(0, 999) }), form, async (i) => {
    const ctx = await staffAction("cms.update");
    const db = await getDb();
    const [page] = await db.select().from(cmsPages).where(and(eq(cmsPages.id, i.id), eq(cmsPages.orgId, ctx.orgId))).limit(1);
    if (!page) throw notFound("Page");
    await savePageMeta(db, ctx, i.id, { title: page.title, seoTitle: page.seoTitle, seoDescription: page.seoDescription, ogImage: page.ogImage, showInNav: i.showInNav, navLabel: i.navLabel, navPosition: i.navPosition });
    refresh("/admin/cms/navigation");
    return { message: "Saved." };
  });
}

/* ─────────────────────────────── Blog ─────────────────────────────── */

const blogSchema = z.object({
  id: zf.optUuid(),
  title: zf.req("Title", 200),
  slug: z.string().trim().max(100).default(""),
  excerpt: zf.optStr(400),
  body: zf.req("Body", 60_000),
  coverImage: zUrlOrPath(),
  authorName: zf.optStr(80),
  tags: z.string().trim().max(300).default(""),
  seoTitle: zf.optStr(120),
  seoDescription: zf.optStr(320),
  intent: z.enum(["save", "publish", "unpublish"]).default("save"),
});

export async function saveBlogPost(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(blogSchema, form, async (i) => {
    const ctx = await staffAction(i.id ? "cms.update" : "cms.create");
    if (i.intent !== "save") await staffAction("cms.approve");
    const slug = slugify(i.slug || i.title);
    if (!slug) throw badRequest("Enter a slug.", { slug: "Required" });
    const db = await getDb();
    const [dupe] = await db.select({ id: blogPosts.id }).from(blogPosts).where(and(eq(blogPosts.orgId, ctx.orgId), eq(blogPosts.slug, slug), i.id ? ne(blogPosts.id, i.id) : undefined)).limit(1);
    if (dupe) throw badRequest("Another post uses that slug.", { slug: "Already in use" });
    const tags = i.tags.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 12);
    const values = { title: i.title, slug, excerpt: i.excerpt, body: i.body, coverImage: i.coverImage || null, authorName: i.authorName, tags, seoTitle: i.seoTitle, seoDescription: i.seoDescription, updatedAt: new Date() };
    let id = i.id;
    let before: typeof blogPosts.$inferSelect | undefined;
    if (i.id) {
      [before] = await db.select().from(blogPosts).where(and(eq(blogPosts.id, i.id), eq(blogPosts.orgId, ctx.orgId))).limit(1);
      if (!before) throw notFound("Post");
      await db.update(blogPosts).set(values).where(eq(blogPosts.id, i.id));
    } else {
      const [created] = await db.insert(blogPosts).values({ orgId: ctx.orgId, ...values }).returning();
      id = created.id;
    }
    if (i.intent === "publish") await db.update(blogPosts).set({ status: "published", publishedAt: before?.publishedAt ?? new Date() }).where(eq(blogPosts.id, id!));
    if (i.intent === "unpublish") await db.update(blogPosts).set({ status: "draft" }).where(eq(blogPosts.id, id!));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: `cms.blog.${i.intent === "save" ? (i.id ? "update" : "create") : i.intent}`, entityType: "blog_post", entityId: id, summary: `Blog post “${i.title}” ${i.intent === "save" ? "saved" : i.intent + "ed"}`, before: before ?? null, after: values });
    refresh("/admin/cms/blog");
    return { message: i.intent === "publish" ? "Published." : i.intent === "unpublish" ? "Moved back to draft." : "Saved.", data: { id } };
  });
}

export async function deleteBlogPost(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("cms.delete");
    const db = await getDb();
    const [before] = await db.select().from(blogPosts).where(and(eq(blogPosts.id, id), eq(blogPosts.orgId, ctx.orgId))).limit(1);
    if (!before) throw notFound("Post");
    await db.delete(blogPosts).where(eq(blogPosts.id, id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "cms.blog.delete", entityType: "blog_post", entityId: id, summary: `Deleted post “${before.title}”`, before });
    refresh("/admin/cms/blog");
    return { message: "Post deleted." };
  });
}

/* ─────────────────────────────── FAQs ─────────────────────────────── */

export async function saveFaq(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({ id: zf.optUuid(), category: z.string().trim().toLowerCase().max(40).default("general"), question: zf.req("Question", 300), answer: zf.req("Answer", 4000), position: zf.int(0, 999), isPublished: zf.bool(), approvedForAssistant: zf.bool() }),
    form,
    async (i) => {
      const ctx = await staffAction(i.id ? "cms.update" : "cms.create");
      const db = await getDb();
      const values = { category: slugify(i.category) || "general", question: i.question, answer: i.answer, position: i.position, isPublished: i.isPublished, approvedForAssistant: i.approvedForAssistant };
      if (i.id) {
        const [before] = await db.select().from(faqs).where(and(eq(faqs.id, i.id), eq(faqs.orgId, ctx.orgId))).limit(1);
        if (!before) throw notFound("FAQ");
        await db.update(faqs).set(values).where(eq(faqs.id, i.id));
        await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "cms.faq.update", entityType: "faq", entityId: i.id, summary: `FAQ updated: ${i.question}`, before, after: values });
      } else {
        const [created] = await db.insert(faqs).values({ orgId: ctx.orgId, ...values }).returning();
        await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "cms.faq.create", entityType: "faq", entityId: created.id, summary: `FAQ added: ${i.question}` });
      }
      refresh("/admin/cms/faqs");
      return { message: "FAQ saved." };
    },
  );
}

export async function deleteFaq(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("cms.delete");
    const db = await getDb();
    const [before] = await db.select().from(faqs).where(and(eq(faqs.id, id), eq(faqs.orgId, ctx.orgId))).limit(1);
    if (!before) throw notFound("FAQ");
    await db.delete(faqs).where(eq(faqs.id, id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "cms.faq.delete", entityType: "faq", entityId: id, summary: `FAQ deleted: ${before.question}`, before });
    refresh("/admin/cms/faqs");
    return { message: "FAQ deleted." };
  });
}

/* ─────────────────────────────── Testimonials ─────────────────────────────── */

export async function createTestimonial(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({ authorName: zf.req("Author", 80), body: zf.req("Testimonial", 2000), rating: zf.optInt(), source: z.string().trim().max(40), sourceUrl: optUrl(), customerId: zf.optUuid(), isVerified: zf.bool() }),
    form,
    async (i) => {
      const ctx = await staffAction("cms.create");
      if (i.rating !== null && (i.rating < 1 || i.rating > 5)) throw badRequest("Rating must be 1–5.", { rating: "1–5" });
      const db = await getDb();
      if (i.customerId) {
        const [c] = await db.select({ id: customers.id }).from(customers).where(and(eq(customers.id, i.customerId), eq(customers.orgId, ctx.orgId))).limit(1);
        if (!c) throw badRequest("Unknown customer.", { customerId: "Not found" });
      }
      const { isVerified } = testimonialRules({ source: i.source, sourceUrl: i.sourceUrl || null, customerId: i.customerId, jobId: null, isVerified: i.isVerified });
      const [created] = await db
        .insert(testimonials)
        .values({ orgId: ctx.orgId, authorName: i.authorName, body: i.body, rating: i.rating, source: i.source, sourceUrl: i.sourceUrl || null, customerId: i.customerId, status: "pending", isVerified })
        .returning();
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "cms.testimonial.create", entityType: "testimonial", entityId: created.id, summary: `Testimonial from ${i.authorName} added (pending approval)`, after: { source: i.source, sourceUrl: i.sourceUrl, customerId: i.customerId, isVerified } });
      refresh("/admin/cms/testimonials");
      return { message: "Added as pending. Approve it to show it on the website." };
    },
  );
}

export async function setTestimonialStatus(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid(), status: z.enum(["approved", "hidden", "pending"]) }), form, async ({ id, status }) => {
    const ctx = await staffAction("cms.approve");
    const db = await getDb();
    await approveTestimonial(db, ctx, id, status);
    refresh("/admin/cms/testimonials");
    return { message: status === "approved" ? "Approved — now eligible to show on the website." : status === "hidden" ? "Hidden from the website." : "Moved back to pending." };
  });
}

export async function deleteTestimonial(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("cms.delete");
    const db = await getDb();
    const [before] = await db.select().from(testimonials).where(and(eq(testimonials.id, id), eq(testimonials.orgId, ctx.orgId))).limit(1);
    if (!before) throw notFound("Testimonial");
    await db.delete(testimonials).where(eq(testimonials.id, id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "cms.testimonial.delete", entityType: "testimonial", entityId: id, summary: `Testimonial from ${before.authorName} deleted`, before });
    refresh("/admin/cms/testimonials");
    return { message: "Deleted." };
  });
}

/* ─────────────────────────────── Gallery & media ─────────────────────────────── */

export async function saveGalleryItem(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({
      id: zf.optUuid(),
      title: zf.req("Title", 160),
      category: z.enum(["automotive", "residential", "commercial"]),
      imageUrl: zUrlOrPath().refine((v) => v.length > 0, "Choose an image"),
      beforeImageUrl: zUrlOrPath(),
      alt: zf.req("Alt text", 300),
      caption: zf.optStr(500),
      isPublished: zf.bool(),
      position: zf.int(0, 9999),
    }),
    form,
    async (i) => {
      const ctx = await staffAction(i.id ? "cms.update" : "cms.create");
      const db = await getDb();
      const values = { title: i.title, category: i.category, imageUrl: i.imageUrl, beforeImageUrl: i.beforeImageUrl || null, alt: i.alt, caption: i.caption, isPublished: i.isPublished, position: i.position };
      if (i.id) {
        const [before] = await db.select().from(galleryItems).where(and(eq(galleryItems.id, i.id), eq(galleryItems.orgId, ctx.orgId))).limit(1);
        if (!before) throw notFound("Gallery item");
        await db.update(galleryItems).set(values).where(eq(galleryItems.id, i.id));
        await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "cms.gallery.update", entityType: "gallery_item", entityId: i.id, summary: `Gallery item “${i.title}” updated`, before, after: values });
      } else {
        const [created] = await db.insert(galleryItems).values({ orgId: ctx.orgId, ...values }).returning();
        await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "cms.gallery.create", entityType: "gallery_item", entityId: created.id, summary: `Gallery item “${i.title}” added` });
      }
      refresh("/admin/cms/gallery");
      return { message: "Gallery item saved." };
    },
  );
}

export async function deleteGalleryItem(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("cms.delete");
    const db = await getDb();
    const [before] = await db.select().from(galleryItems).where(and(eq(galleryItems.id, id), eq(galleryItems.orgId, ctx.orgId))).limit(1);
    if (!before) throw notFound("Gallery item");
    await db.delete(galleryItems).where(eq(galleryItems.id, id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "cms.gallery.delete", entityType: "gallery_item", entityId: id, summary: `Gallery item “${before.title}” deleted`, before });
    refresh("/admin/cms/gallery");
    return { message: "Deleted." };
  });
}

export async function uploadMedia(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ alt: zf.req("Alt text", 300), folder: z.string().trim().max(40).default("general"), license: zf.optStr(300) }), form, async (i) => {
    const ctx = await staffAction("cms.create");
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) throw badRequest("Choose an image to upload.", { file: "Required" });
    const db = await getDb();
    const m = await saveMedia(db, { orgId: ctx.orgId, userId: ctx.userId, file, alt: i.alt, folder: slugify(i.folder) || "general", license: i.license });
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "cms.media.upload", entityType: "media_asset", entityId: m.id, summary: `Uploaded ${file.name}`, after: { url: m.url, alt: i.alt, folder: i.folder } });
    refresh("/admin/cms/media");
    return { message: "Uploaded.", data: { url: m.url } };
  });
}

export async function deleteMediaAction(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("cms.delete");
    const db = await getDb();
    await deleteMedia(db, ctx, id);
    refresh("/admin/cms/media");
    return { message: "Image deleted." };
  });
}

/* ─────────────────────────────── Redirects & announcements ─────────────────────────────── */

export async function saveRedirect(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.optUuid(), fromPath: zf.req("Old path", 300), toPath: zf.req("New path", 500), statusCode: z.enum(["301", "302"]), isActive: zf.bool() }), form, async (i) => {
    const ctx = await staffAction(i.id ? "cms.update" : "cms.create");
    const { fromPath, toPath } = validateRedirect(i);
    const db = await getDb();
    const [dupe] = await db.select({ id: redirects.id }).from(redirects).where(and(eq(redirects.orgId, ctx.orgId), eq(redirects.fromPath, fromPath), i.id ? ne(redirects.id, i.id) : undefined)).limit(1);
    if (dupe) throw badRequest("A redirect for that path already exists.", { fromPath: "Already redirected" });
    const [loop] = await db.select({ id: redirects.id }).from(redirects).where(and(eq(redirects.orgId, ctx.orgId), eq(redirects.fromPath, toPath), eq(redirects.toPath, fromPath))).limit(1);
    if (loop) throw badRequest("That would create a redirect loop.", { toPath: "Loops back" });
    const values = { fromPath, toPath, statusCode: Number(i.statusCode), isActive: i.isActive };
    if (i.id) {
      const [before] = await db.select().from(redirects).where(and(eq(redirects.id, i.id), eq(redirects.orgId, ctx.orgId))).limit(1);
      if (!before) throw notFound("Redirect");
      await db.update(redirects).set(values).where(eq(redirects.id, i.id));
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "cms.redirect.update", entityType: "redirect", entityId: i.id, summary: `Redirect ${fromPath} → ${toPath}`, before, after: values });
    } else {
      const [created] = await db.insert(redirects).values({ orgId: ctx.orgId, ...values }).returning();
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "cms.redirect.create", entityType: "redirect", entityId: created.id, summary: `Redirect ${fromPath} → ${toPath}` });
    }
    refresh("/admin/cms/redirects");
    return { message: "Redirect saved." };
  });
}

export async function deleteRedirect(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("cms.delete");
    const db = await getDb();
    const [before] = await db.select().from(redirects).where(and(eq(redirects.id, id), eq(redirects.orgId, ctx.orgId))).limit(1);
    if (!before) throw notFound("Redirect");
    await db.delete(redirects).where(eq(redirects.id, id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "cms.redirect.delete", entityType: "redirect", entityId: id, summary: `Redirect ${before.fromPath} removed`, before });
    refresh("/admin/cms/redirects");
    return { message: "Redirect removed." };
  });
}

export async function saveAnnouncement(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({ id: zf.optUuid(), message: zf.req("Message", 200), linkLabel: zf.optStr(40), linkUrl: zUrlOrPath(), isActive: zf.bool(), startsAt: z.string().default(""), endsAt: z.string().default("") }),
    form,
    async (i) => {
      const ctx = await staffAction(i.id ? "cms.update" : "cms.create");
      if (i.linkLabel && !i.linkUrl) throw badRequest("Add a link for the button label.", { linkUrl: "Required with a label" });
      const db = await getDb();
      const tz = (await getSetting(db, ctx.orgId, "regional")).timezone;
      const startsAt = localInputToUtc(i.startsAt, tz);
      const endsAt = localInputToUtc(i.endsAt, tz);
      if (startsAt && endsAt && endsAt <= startsAt) throw badRequest("The end must be after the start.", { endsAt: "Before start" });
      const values = { message: i.message, linkLabel: i.linkLabel, linkUrl: i.linkUrl || null, isActive: i.isActive, startsAt, endsAt };
      if (i.id) {
        const [before] = await db.select().from(announcements).where(and(eq(announcements.id, i.id), eq(announcements.orgId, ctx.orgId))).limit(1);
        if (!before) throw notFound("Announcement");
        await db.update(announcements).set(values).where(eq(announcements.id, i.id));
        await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "cms.announcement.update", entityType: "announcement", entityId: i.id, summary: "Announcement updated", before, after: values });
      } else {
        const [created] = await db.insert(announcements).values({ orgId: ctx.orgId, ...values }).returning();
        await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "cms.announcement.create", entityType: "announcement", entityId: created.id, summary: "Announcement created", after: values });
      }
      refresh("/admin/cms/announcements");
      return { message: "Announcement saved. The site shows the first active one in its window." };
    },
  );
}

export async function deleteAnnouncement(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("cms.delete");
    const db = await getDb();
    const [before] = await db.select().from(announcements).where(and(eq(announcements.id, id), eq(announcements.orgId, ctx.orgId))).limit(1);
    if (!before) throw notFound("Announcement");
    await db.delete(announcements).where(eq(announcements.id, id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "cms.announcement.delete", entityType: "announcement", entityId: id, summary: "Announcement deleted", before });
    refresh("/admin/cms/announcements");
    return { message: "Deleted." };
  });
}

/* ─────────────────────────────── Service areas & guidance ─────────────────────────────── */

export async function saveServiceArea(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.optUuid(), name: zf.req("Name", 80), slug: z.string().trim().max(80).default(""), locationId: zf.optUuid(), description: z.string().trim().max(8000).default(""), isPublished: zf.bool() }), form, async (i) => {
    const ctx = await staffAction(i.id ? "cms.update" : "cms.create");
    if (i.isPublished) {
      await staffAction("cms.approve");
      assertServiceAreaPublishable(i.description);
    }
    const slug = slugify(i.slug || i.name);
    if (!slug) throw badRequest("Enter a slug.", { slug: "Required" });
    if (RESERVED_SEGMENTS.includes(slug)) throw badRequest("That slug is reserved.", { slug: "Reserved" });
    const db = await getDb();
    if (i.locationId) {
      const [l] = await db.select({ id: locations.id }).from(locations).where(and(eq(locations.id, i.locationId), eq(locations.orgId, ctx.orgId))).limit(1);
      if (!l) throw badRequest("Unknown location.", { locationId: "Not found" });
    }
    if (i.description) await assertUniqueAreaDescription(db, ctx.orgId, i.id, i.description);
    const [dupe] = await db.select({ id: serviceAreas.id }).from(serviceAreas).where(and(eq(serviceAreas.orgId, ctx.orgId), eq(serviceAreas.slug, slug), i.id ? ne(serviceAreas.id, i.id) : undefined)).limit(1);
    if (dupe) throw badRequest("Another area uses that slug.", { slug: "Already in use" });
    const values = { name: i.name, slug, locationId: i.locationId, description: i.description || null, isPublished: i.isPublished };
    if (i.id) {
      const [before] = await db.select().from(serviceAreas).where(and(eq(serviceAreas.id, i.id), eq(serviceAreas.orgId, ctx.orgId))).limit(1);
      if (!before) throw notFound("Service area");
      await db.update(serviceAreas).set(values).where(eq(serviceAreas.id, i.id));
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "cms.service_area.update", entityType: "service_area", entityId: i.id, summary: `Service area “${i.name}” ${i.isPublished && !before.isPublished ? "published" : "updated"}`, before, after: values });
    } else {
      const [created] = await db.insert(serviceAreas).values({ orgId: ctx.orgId, ...values }).returning();
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "cms.service_area.create", entityType: "service_area", entityId: created.id, summary: `Service area “${i.name}” created` });
    }
    refresh("/admin/cms/areas");
    return { message: "Service area saved." };
  });
}

export async function deleteServiceArea(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("cms.delete");
    const db = await getDb();
    const [before] = await db.select().from(serviceAreas).where(and(eq(serviceAreas.id, id), eq(serviceAreas.orgId, ctx.orgId))).limit(1);
    if (!before) throw notFound("Service area");
    await db.delete(serviceAreas).where(eq(serviceAreas.id, id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "cms.service_area.delete", entityType: "service_area", entityId: id, summary: `Service area “${before.name}” deleted`, before });
    refresh("/admin/cms/areas");
    return { message: "Deleted." };
  });
}

const vlt = () =>
  z
    .union([z.literal(""), z.coerce.number().int().min(0).max(100)])
    .optional()
    .transform((v) => (v === "" || v === undefined ? null : v));

export async function saveGuidance(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({
      id: zf.optUuid(),
      jurisdiction: zf.req("Jurisdiction", 80),
      summary: zf.req("Summary", 4000),
      frontSideVlt: vlt(),
      rearSideVlt: vlt(),
      rearWindowVlt: vlt(),
      windshieldRule: zf.optStr(500),
      sourceUrl: optUrl(),
      effectiveOn: zf.optDate(),
      verifiedBy: zf.optStr(120),
      publish: zf.bool(),
    }),
    form,
    async (i) => {
      const ctx = await staffAction(i.id ? "cms.update" : "cms.create");
      if (i.publish) {
        await staffAction("cms.approve");
        assertGuidancePublishable({ sourceUrl: i.sourceUrl || null, effectiveOn: i.effectiveOn, verifiedBy: i.verifiedBy });
      }
      const db = await getDb();
      const values = {
        jurisdiction: i.jurisdiction,
        summary: i.summary,
        frontSideVlt: i.frontSideVlt,
        rearSideVlt: i.rearSideVlt,
        rearWindowVlt: i.rearWindowVlt,
        windshieldRule: i.windshieldRule,
        sourceUrl: i.sourceUrl || null,
        effectiveOn: i.effectiveOn,
        verifiedBy: i.verifiedBy,
        status: i.publish ? ("published" as const) : ("draft" as const),
      };
      if (i.id) {
        const [before] = await db.select().from(tintLawGuidance).where(and(eq(tintLawGuidance.id, i.id), eq(tintLawGuidance.orgId, ctx.orgId))).limit(1);
        if (!before) throw notFound("Guidance");
        const verifiedChanged = before.verifiedBy !== i.verifiedBy || before.sourceUrl !== values.sourceUrl || before.effectiveOn !== i.effectiveOn;
        await db.update(tintLawGuidance).set({ ...values, verifiedAt: i.verifiedBy ? (verifiedChanged || !before.verifiedAt ? new Date() : before.verifiedAt) : null }).where(eq(tintLawGuidance.id, i.id));
        await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: i.publish && before.status !== "published" ? "cms.guidance.publish" : "cms.guidance.update", entityType: "tint_law_guidance", entityId: i.id, summary: `Tint guidance for ${i.jurisdiction} ${i.publish ? "published" : "saved as draft"}`, before, after: values });
      } else {
        const [created] = await db.insert(tintLawGuidance).values({ orgId: ctx.orgId, ...values, verifiedAt: i.verifiedBy ? new Date() : null }).returning();
        await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "cms.guidance.create", entityType: "tint_law_guidance", entityId: created.id, summary: `Tint guidance for ${i.jurisdiction} created (${values.status})`, after: values });
      }
      refresh("/admin/cms/guidance");
      return { message: i.publish ? "Published with its source and verifier." : "Saved as draft — not shown publicly." };
    },
  );
}

export async function deleteGuidance(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("cms.delete");
    const db = await getDb();
    const [before] = await db.select().from(tintLawGuidance).where(and(eq(tintLawGuidance.id, id), eq(tintLawGuidance.orgId, ctx.orgId))).limit(1);
    if (!before) throw notFound("Guidance");
    await db.delete(tintLawGuidance).where(eq(tintLawGuidance.id, id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "cms.guidance.delete", entityType: "tint_law_guidance", entityId: id, summary: `Tint guidance for ${before.jurisdiction} deleted`, before });
    refresh("/admin/cms/guidance");
    return { message: "Deleted." };
  });
}
