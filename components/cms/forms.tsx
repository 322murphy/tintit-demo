"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/field";
import { Alert } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { MediaPicker, type MediaOption } from "./media-picker";
import { MarkdownPreview } from "./markdown-preview";
import {
  createPageAction,
  createTestimonial,
  saveAnnouncement,
  saveBlogPost,
  saveFaq,
  saveGalleryItem,
  saveGuidance,
  saveNavItem,
  savePageMetaAction,
  saveRedirect,
  saveServiceArea,
  uploadMedia,
} from "@/app/admin/cms/actions";

export function NewPageForm() {
  return (
    <ActionForm action={createPageAction} redirectTo={(s) => (s.data?.id ? `/admin/cms/pages/${String(s.data.id)}` : undefined)}>
      {(state) => (
        <div className="space-y-3">
          <Input label="Page title" name="title" required error={fieldError(state, "title")} />
          <Input label="URL slug" name="slug" hint="Optional — generated from the title. Becomes /your-slug." error={fieldError(state, "slug")} />
          <SubmitButton>Create page</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

type PageMeta = { id: string; title: string; slug: string; kind: string; seoTitle: string | null; seoDescription: string | null; ogImage: string | null; showInNav: boolean; navLabel: string | null; navPosition: number };

export function PageMetaForm({ page, media, disabled }: { page: PageMeta; media: MediaOption[]; disabled?: boolean }) {
  const [desc, setDesc] = useState(page.seoDescription ?? "");
  return (
    <ActionForm action={savePageMetaAction} successMessage="Saved.">
      {(state) => (
        <fieldset disabled={disabled} className="space-y-3">
          <input type="hidden" name="id" value={page.id} />
          <Input label="Title" name="title" required defaultValue={page.title} error={fieldError(state, "title")} />
          {page.kind === "custom" ? (
            <Input label="URL slug" name="slug" defaultValue={page.slug} hint="Changing it adds a 301 redirect from the old URL" error={fieldError(state, "slug")} />
          ) : (
            <p className="text-xs text-muted">
              URL: <span className="font-mono">{page.slug === "home" ? "/" : `/${page.slug}`}</span> (fixed for {page.kind} pages)
            </p>
          )}
          <Input label="SEO title" name="seoTitle" defaultValue={page.seoTitle ?? ""} maxLength={120} error={fieldError(state, "seoTitle")} />
          <Textarea label="SEO description" name="seoDescription" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} hint={`${desc.length}/160 recommended`} error={fieldError(state, "seoDescription")} />
          <MediaPicker name="ogImage" label="Social share image" media={media} defaultValue={page.ogImage ?? ""} error={fieldError(state, "ogImage")} />
          <Checkbox name="showInNav" label="Show in website navigation" defaultChecked={page.showInNav} />
          <div className="grid grid-cols-[1fr_90px] gap-2">
            <Input label="Nav label" name="navLabel" defaultValue={page.navLabel ?? ""} placeholder={page.title} />
            <Input label="Position" name="navPosition" inputMode="numeric" defaultValue={page.navPosition} error={fieldError(state, "navPosition")} />
          </div>
          {!disabled ? <SubmitButton size="sm" variant="outline">Save page settings</SubmitButton> : null}
        </fieldset>
      )}
    </ActionForm>
  );
}

export function NavItemForm({ page }: { page: { id: string; title: string; showInNav: boolean; navLabel: string | null; navPosition: number } }) {
  return (
    <ActionForm action={saveNavItem} showStatus={false}>
      {(state) => (
        <div className="grid items-center gap-2 sm:grid-cols-[1fr_200px_90px_auto]">
          <input type="hidden" name="id" value={page.id} />
          <input type="hidden" name="title" value={page.title} />
          <Checkbox name="showInNav" label={page.title} defaultChecked={page.showInNav} />
          <input name="navLabel" aria-label={`${page.title} nav label`} defaultValue={page.navLabel ?? ""} placeholder={page.title} className="h-8 rounded-md border border-border-strong bg-surface px-2 text-sm" />
          <input name="navPosition" aria-label={`${page.title} position`} inputMode="numeric" defaultValue={page.navPosition} className="h-8 rounded-md border border-border-strong bg-surface px-2 text-sm tabular" />
          <span className="flex items-center gap-2">
            <SubmitButton size="xs" variant="outline">
              Save
            </SubmitButton>
            {state.at ? state.ok ? <Check className="size-4 text-success" aria-label="Saved" /> : <span className="text-xs text-danger">{state.error}</span> : null}
          </span>
        </div>
      )}
    </ActionForm>
  );
}

type Post = { id: string; title: string; slug: string; excerpt: string | null; body: string; coverImage: string | null; authorName: string | null; tags: string[]; seoTitle: string | null; seoDescription: string | null; status: "draft" | "published" };

export function BlogForm({ post, media, canPublish }: { post?: Post; media: MediaOption[]; canPublish: boolean }) {
  const [body, setBody] = useState(post?.body ?? "");
  const [tab, setTab] = useState<"write" | "preview">("write");
  return (
    <ActionForm action={saveBlogPost} redirectTo={(s) => (!post && s.data?.id ? `/admin/cms/blog/${String(s.data.id)}` : undefined)}>
      {(state) => (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-4">
            {post ? <input type="hidden" name="id" value={post.id} /> : null}
            <Input label="Title" name="title" required defaultValue={post?.title ?? ""} error={fieldError(state, "title")} />
            <Textarea label="Excerpt" name="excerpt" rows={2} defaultValue={post?.excerpt ?? ""} hint="Shown on the blog index and in search results" />
            <div>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-sm font-medium">Body (Markdown)</span>
                <span className="flex gap-1 text-xs">
                  {(["write", "preview"] as const).map((t) => (
                    <button key={t} type="button" onClick={() => setTab(t)} className={cn("rounded px-2 py-1", tab === t ? "bg-surface-3 font-semibold" : "text-muted hover:text-fg")} aria-pressed={tab === t}>
                      {t === "write" ? "Write" : "Preview"}
                    </button>
                  ))}
                </span>
              </div>
              <textarea name="body" value={body} onChange={(e) => setBody(e.target.value)} rows={18} className={cn("block w-full rounded-lg border border-border-strong bg-surface px-3 py-2 font-mono text-[13px]", tab === "preview" && "hidden")} aria-label="Post body" aria-invalid={fieldError(state, "body") ? true : undefined} />
              {tab === "preview" ? <div className="min-h-[300px] rounded-lg border border-border p-4">{body ? <MarkdownPreview source={body} /> : <p className="text-sm text-muted">Nothing to preview.</p>}</div> : null}
              {fieldError(state, "body") ? <p className="mt-1 text-xs font-medium text-danger">{fieldError(state, "body")}</p> : null}
            </div>
          </div>
          <div className="space-y-4">
            <Input label="URL slug" name="slug" defaultValue={post?.slug ?? ""} hint="/blog/your-slug" error={fieldError(state, "slug")} />
            <MediaPicker name="coverImage" label="Cover image" media={media} defaultValue={post?.coverImage ?? ""} error={fieldError(state, "coverImage")} />
            <Input label="Author" name="authorName" defaultValue={post?.authorName ?? ""} />
            <Input label="Tags" name="tags" defaultValue={post?.tags.join(", ") ?? ""} hint="Comma separated" />
            <Input label="SEO title" name="seoTitle" defaultValue={post?.seoTitle ?? ""} />
            <Textarea label="SEO description" name="seoDescription" rows={2} defaultValue={post?.seoDescription ?? ""} />
            <div className="flex flex-wrap gap-2">
              <SubmitButton name="intent" value="save" variant="outline" pendingLabel="Saving…">
                {post ? "Save" : "Save draft"}
              </SubmitButton>
              {canPublish ? (
                post?.status === "published" ? (
                  <SubmitButton name="intent" value="unpublish" variant="secondary">
                    Unpublish
                  </SubmitButton>
                ) : (
                  <SubmitButton name="intent" value="publish">
                    {post ? "Publish" : "Save & publish"}
                  </SubmitButton>
                )
              ) : null}
            </div>
            <p className="text-xs text-muted">Only publish accurate, original content. Product performance claims must match verified spec sheets.</p>
          </div>
        </div>
      )}
    </ActionForm>
  );
}

export function FaqForm({ faq, categories }: { faq?: { id: string; category: string; question: string; answer: string; position: number; isPublished: boolean; approvedForAssistant: boolean }; categories: string[] }) {
  return (
    <ActionForm action={saveFaq} successMessage="Saved." resetOnSuccess={!faq}>
      {(state) => (
        <div className="space-y-3">
          {faq ? <input type="hidden" name="id" value={faq.id} /> : null}
          <div className="grid grid-cols-[1fr_100px] gap-3">
            <Input label="Category" name="category" defaultValue={faq?.category ?? "general"} list="faq-categories" error={fieldError(state, "category")} />
            <Input label="Order" name="position" inputMode="numeric" defaultValue={faq?.position ?? 0} />
          </div>
          <datalist id="faq-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <Input label="Question" name="question" required defaultValue={faq?.question ?? ""} error={fieldError(state, "question")} />
          <Textarea label="Answer" name="answer" required rows={4} defaultValue={faq?.answer ?? ""} error={fieldError(state, "answer")} />
          <Checkbox name="isPublished" label="Published on the website" defaultChecked={faq?.isPublished ?? true} />
          <Checkbox name="approvedForAssistant" label="Approved for the website assistant" hint="The assistant only answers from approved FAQs" defaultChecked={faq?.approvedForAssistant ?? true} />
          <SubmitButton size="sm">{faq ? "Save FAQ" : "Add FAQ"}</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function TestimonialForm({ customers }: { customers: { id: string; name: string }[] }) {
  const [customer, setCustomer] = useState("");
  const [url, setUrl] = useState("");
  return (
    <ActionForm action={createTestimonial} resetOnSuccess successMessage="Added.">
      {(state) => (
        <div className="space-y-3">
          <Alert tone="warning">Never publish fabricated, paid-for or edited reviews. Every testimonial must trace to a real customer or a public review URL.</Alert>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Author (as they agreed to be shown)" name="authorName" required placeholder="e.g. Maria G." error={fieldError(state, "authorName")} />
            <Select label="Rating" name="rating" defaultValue="" options={[{ value: "", label: "No rating" }, ...[5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: `${n} star${n === 1 ? "" : "s"}` }))]} error={fieldError(state, "rating")} />
          </div>
          <Textarea label="Testimonial (verbatim)" name="body" required rows={4} error={fieldError(state, "body")} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Select label="Source" name="source" defaultValue="google" options={[{ value: "google", label: "Google review" }, { value: "facebook", label: "Facebook" }, { value: "yelp", label: "Yelp" }, { value: "direct", label: "Direct from customer (email/text)" }, { value: "feedback", label: "Feedback form" }, { value: "other", label: "Other" }]} error={fieldError(state, "source")} />
            <Input label="Source URL" name="sourceUrl" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" error={fieldError(state, "sourceUrl")} />
          </div>
          <Select label="Customer" name="customerId" value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Not linked" options={customers.map((c) => ({ value: c.id, label: c.name }))} error={fieldError(state, "customerId")} hint="Link the customer who wrote it, or give the public source URL" />
          <Checkbox name="isVerified" label="Mark as verified" disabled={!customer && !url} hint={!customer && !url ? "Requires a linked customer or source URL" : "Verified testimonials are shown first"} />
          <SubmitButton>Add testimonial</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

type Gallery = { id: string; title: string; category: "automotive" | "residential" | "commercial"; imageUrl: string; beforeImageUrl: string | null; alt: string; caption: string | null; isPublished: boolean; position: number };

export function GalleryForm({ item, media, nextPosition }: { item?: Gallery; media: MediaOption[]; nextPosition?: number }) {
  return (
    <ActionForm action={saveGalleryItem} successMessage="Saved." resetOnSuccess={!item}>
      {(state) => (
        <div className="space-y-3">
          {item ? <input type="hidden" name="id" value={item.id} /> : null}
          <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
            <Input label="Title" name="title" required defaultValue={item?.title ?? ""} error={fieldError(state, "title")} />
            <Select label="Category" name="category" defaultValue={item?.category ?? "automotive"} options={[{ value: "automotive", label: "Automotive" }, { value: "residential", label: "Residential" }, { value: "commercial", label: "Commercial" }]} />
          </div>
          <MediaPicker name="imageUrl" label="Image (after)" media={media} defaultValue={item?.imageUrl ?? ""} error={fieldError(state, "imageUrl")} />
          <MediaPicker name="beforeImageUrl" label="Before image (optional)" media={media} defaultValue={item?.beforeImageUrl ?? ""} error={fieldError(state, "beforeImageUrl")} />
          <Input label="Alt text" name="alt" required defaultValue={item?.alt ?? ""} hint="Describe the image for screen readers" error={fieldError(state, "alt")} />
          <Input label="Caption" name="caption" defaultValue={item?.caption ?? ""} />
          <div className="flex items-end gap-4">
            <Input label="Order" name="position" inputMode="numeric" defaultValue={item?.position ?? nextPosition ?? 0} wrapperClassName="w-24" />
            <Checkbox name="isPublished" label="Published" defaultChecked={item?.isPublished ?? true} className="mb-2" />
          </div>
          <SubmitButton size="sm">{item ? "Save" : "Add to gallery"}</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function MediaUploadForm({ folders }: { folders: string[] }) {
  return (
    <ActionForm action={uploadMedia} resetOnSuccess successMessage="Uploaded.">
      {(state) => (
        <div className="grid items-end gap-3 md:grid-cols-[1fr_1fr_160px_1fr_auto]">
          <Input label="Image" name="file" type="file" accept="image/jpeg,image/png,image/webp" required error={fieldError(state, "file")} hint="JPG, PNG or WEBP, max 10 MB" />
          <Input label="Alt text" name="alt" required error={fieldError(state, "alt")} />
          <Input label="Folder" name="folder" defaultValue="general" list="media-folders" />
          <datalist id="media-folders">
            {folders.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
          <Input label="License / credit" name="license" placeholder="e.g. Own photo, © 2026 TINT it" />
          <SubmitButton pendingLabel="Uploading…">Upload</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function CopyUrlButton({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        const full = url.startsWith("/") ? `${window.location.origin}${url}` : url;
        await navigator.clipboard?.writeText(full).catch(() => undefined);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="inline-flex h-7 items-center gap-1 rounded-lg border border-border-strong px-2 text-xs font-medium hover:bg-surface-2"
    >
      {copied ? <Check className="size-3.5 text-success" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
      {copied ? "Copied" : "Copy URL"}
    </button>
  );
}

export function RedirectForm({ r }: { r?: { id: string; fromPath: string; toPath: string; statusCode: number; isActive: boolean } }) {
  return (
    <ActionForm action={saveRedirect} successMessage="Saved." resetOnSuccess={!r}>
      {(state) => (
        <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_120px_auto]">
          {r ? <input type="hidden" name="id" value={r.id} /> : null}
          <Input label="Old path" name="fromPath" required defaultValue={r?.fromPath ?? ""} placeholder="/old-page" error={fieldError(state, "fromPath")} />
          <Input label="Redirect to" name="toPath" required defaultValue={r?.toPath ?? ""} placeholder="/new-page" error={fieldError(state, "toPath")} />
          <Select label="Type" name="statusCode" defaultValue={String(r?.statusCode ?? 301)} options={[{ value: "301", label: "301 permanent" }, { value: "302", label: "302 temporary" }]} />
          <SubmitButton variant="outline">{r ? "Save" : "Add redirect"}</SubmitButton>
          <Checkbox name="isActive" label="Active" defaultChecked={r?.isActive ?? true} className="sm:col-span-4" />
        </div>
      )}
    </ActionForm>
  );
}

export function AnnouncementForm({ a }: { a?: { id: string; message: string; linkLabel: string | null; linkUrl: string | null; isActive: boolean; startsLocal: string; endsLocal: string } }) {
  return (
    <ActionForm action={saveAnnouncement} successMessage="Saved." resetOnSuccess={!a}>
      {(state) => (
        <div className="space-y-3">
          {a ? <input type="hidden" name="id" value={a.id} /> : null}
          <Input label="Message" name="message" required maxLength={200} defaultValue={a?.message ?? ""} error={fieldError(state, "message")} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Link label" name="linkLabel" defaultValue={a?.linkLabel ?? ""} />
            <Input label="Link URL" name="linkUrl" defaultValue={a?.linkUrl ?? ""} placeholder="/quote" error={fieldError(state, "linkUrl")} />
            <Input label="Starts (business time)" name="startsAt" type="datetime-local" defaultValue={a?.startsLocal ?? ""} />
            <Input label="Ends (business time)" name="endsAt" type="datetime-local" defaultValue={a?.endsLocal ?? ""} error={fieldError(state, "endsAt")} />
          </div>
          <Checkbox name="isActive" label="Active" defaultChecked={a?.isActive ?? true} />
          <SubmitButton size="sm">{a ? "Save" : "Add announcement"}</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function ServiceAreaForm({ area, locations, minChars, canPublish }: { area?: { id: string; name: string; slug: string; locationId: string | null; description: string | null; isPublished: boolean }; locations: { id: string; name: string }[]; minChars: number; canPublish: boolean }) {
  const [desc, setDesc] = useState(area?.description ?? "");
  const [publish, setPublish] = useState(area?.isPublished ?? false);
  const short = desc.trim().length < minChars;
  return (
    <ActionForm action={saveServiceArea} successMessage="Saved." resetOnSuccess={!area}>
      {(state) => (
        <div className="space-y-3">
          {area ? <input type="hidden" name="id" value={area.id} /> : null}
          <div className="grid gap-3 sm:grid-cols-3">
            <Input label="Area name" name="name" required defaultValue={area?.name ?? ""} error={fieldError(state, "name")} />
            <Input label="Slug" name="slug" defaultValue={area?.slug ?? ""} error={fieldError(state, "slug")} />
            <Select label="Serving location" name="locationId" defaultValue={area?.locationId ?? ""} placeholder="—" options={locations.map((l) => ({ value: l.id, label: l.name }))} />
          </div>
          <Textarea label="Unique description" name="description" rows={7} value={desc} onChange={(e) => setDesc(e.target.value)} error={fieldError(state, "description")} hint={`${desc.trim().length}/${minChars} characters minimum to publish`} />
          <p className="text-xs text-muted">Write about this area specifically — travel times, typical homes or vehicles, local sun exposure, what customers here ask for. Search engines penalize thin, copy-pasted city pages, and duplicate descriptions are rejected.</p>
          <label className={cn("flex items-center gap-2 text-sm", (!canPublish || short) && "opacity-60")}>
            <input type="checkbox" name="isPublished" checked={publish} disabled={!canPublish || (short && !publish)} onChange={(e) => setPublish(e.target.checked)} className="size-4 accent-[var(--brand)]" />
            Published {short ? `(needs ${minChars - desc.trim().length} more characters)` : ""}
          </label>
          <SubmitButton size="sm">{area ? "Save area" : "Add area"}</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

type Guidance = { id: string; jurisdiction: string; summary: string; frontSideVlt: number | null; rearSideVlt: number | null; rearWindowVlt: number | null; windshieldRule: string | null; sourceUrl: string | null; effectiveOn: string | null; verifiedBy: string | null; status: "draft" | "published" };

export function GuidanceForm({ g, canPublish }: { g?: Guidance; canPublish: boolean }) {
  return (
    <ActionForm action={saveGuidance} successMessage="Saved." resetOnSuccess={!g}>
      {(state) => (
        <div className="space-y-3">
          {g ? <input type="hidden" name="id" value={g.id} /> : null}
          <Alert tone="warning">Tint limits change and have exceptions. Copy values only from the official statute or agency page, record the effective date, and name the person who verified them.</Alert>
          <Input label="Jurisdiction" name="jurisdiction" required defaultValue={g?.jurisdiction ?? ""} placeholder="e.g. Texas" error={fieldError(state, "jurisdiction")} />
          <Textarea label="Summary" name="summary" required rows={4} defaultValue={g?.summary ?? ""} error={fieldError(state, "summary")} />
          <div className="grid gap-3 sm:grid-cols-3">
            <Input label="Front side VLT % (min)" name="frontSideVlt" inputMode="numeric" defaultValue={g?.frontSideVlt ?? ""} error={fieldError(state, "frontSideVlt")} />
            <Input label="Rear side VLT % (min)" name="rearSideVlt" inputMode="numeric" defaultValue={g?.rearSideVlt ?? ""} error={fieldError(state, "rearSideVlt")} />
            <Input label="Rear window VLT % (min)" name="rearWindowVlt" inputMode="numeric" defaultValue={g?.rearWindowVlt ?? ""} error={fieldError(state, "rearWindowVlt")} />
          </div>
          <Input label="Windshield rule" name="windshieldRule" defaultValue={g?.windshieldRule ?? ""} placeholder="e.g. Non-reflective strip above the AS-1 line" />
          <div className="grid gap-3 sm:grid-cols-3">
            <Input label="Official source URL" name="sourceUrl" type="url" defaultValue={g?.sourceUrl ?? ""} error={fieldError(state, "sourceUrl")} />
            <Input label="Effective date" name="effectiveOn" type="date" defaultValue={g?.effectiveOn ?? ""} error={fieldError(state, "effectiveOn")} />
            <Input label="Verified by" name="verifiedBy" defaultValue={g?.verifiedBy ?? ""} placeholder="Full name" error={fieldError(state, "verifiedBy")} />
          </div>
          <Checkbox name="publish" label="Published" hint="Requires source URL, effective date and verifier" defaultChecked={g?.status === "published"} disabled={!canPublish} />
          <SubmitButton size="sm">{g ? "Save guidance" : "Add guidance"}</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}
