/**
 * Website section vocabulary shared by the CMS editor (client) and the
 * server-side validator. Props mirror what the public site renders.
 */
export type FieldKind = "text" | "textarea" | "markdown" | "image" | "cta" | "bullets" | "items" | "boolean" | "select";

export type FieldDef = { key: string; label: string; kind: FieldKind; hint?: string; required?: boolean; options?: { value: string; label: string }[] };

export type SectionDef = { type: string; label: string; description: string; fields: FieldDef[]; defaults: Record<string, unknown> };

const eyebrow: FieldDef = { key: "eyebrow", label: "Eyebrow", kind: "text", hint: "Short label above the title" };
const title: FieldDef = { key: "title", label: "Title", kind: "text", required: true };
const body: FieldDef = { key: "body", label: "Body", kind: "textarea" };

export const SECTION_LIBRARY: SectionDef[] = [
  {
    type: "hero",
    label: "Hero",
    description: "Large headline with buttons and a background image.",
    fields: [eyebrow, title, { key: "subtitle", label: "Subtitle", kind: "textarea" }, { key: "primaryCta", label: "Primary button", kind: "cta" }, { key: "secondaryCta", label: "Secondary button", kind: "cta" }, { key: "image", label: "Background image", kind: "image" }],
    defaults: { eyebrow: "", title: "A clear, specific headline", subtitle: "One or two sentences that explain the benefit.", primaryCta: { label: "Get an instant quote", href: "/quote" }, secondaryCta: { label: "Book online", href: "/book" }, image: "" },
  },
  { type: "serviceGrid", label: "Service grid", description: "Enabled website services from Settings → Services.", fields: [eyebrow, title], defaults: { eyebrow: "What we tint", title: "Services" } },
  { type: "filmCompare", label: "Film comparison", description: "Active films side by side. Specs show only when verified.", fields: [eyebrow, title, body], defaults: { eyebrow: "Film technology", title: "Compare films", body: "" } },
  {
    type: "split",
    label: "Image + text",
    description: "Text with bullets beside an image.",
    fields: [eyebrow, title, body, { key: "bullets", label: "Bullets", kind: "bullets" }, { key: "image", label: "Image", kind: "image" }, { key: "reverse", label: "Image on the left", kind: "boolean" }, { key: "cta", label: "Button", kind: "cta" }],
    defaults: { eyebrow: "", title: "Section title", body: "Supporting text.", bullets: [], image: "", reverse: false, cta: { label: "", href: "" } },
  },
  { type: "visualizerTeaser", label: "Visualizer teaser", description: "Promotes the shade visualizer.", fields: [eyebrow, title, body, { key: "cta", label: "Button", kind: "cta" }], defaults: { eyebrow: "Shade preview", title: "Preview the look before you commit", body: "Visualizations are approximations.", cta: { label: "Open the visualizer", href: "/visualizer" } } },
  { type: "packages", label: "Packages", description: "Featured packages with live prices.", fields: [eyebrow, title, body], defaults: { eyebrow: "Packages", title: "Good, better, best", body: "" } },
  { type: "steps", label: "Steps", description: "Numbered how-it-works steps.", fields: [eyebrow, title, { key: "items", label: "Steps", kind: "items" }], defaults: { eyebrow: "How it works", title: "How it works", items: [{ title: "Step one", body: "Describe the step." }] } },
  {
    type: "gallery",
    label: "Gallery",
    description: "Published gallery images.",
    fields: [eyebrow, title, { key: "category", label: "Category", kind: "select", options: [{ value: "", label: "All categories" }, { value: "automotive", label: "Automotive" }, { value: "residential", label: "Residential" }, { value: "commercial", label: "Commercial" }] }],
    defaults: { eyebrow: "Recent work", title: "Gallery", category: "" },
  },
  { type: "testimonials", label: "Testimonials", description: "Approved testimonials only — never fabricated.", fields: [eyebrow, title], defaults: { eyebrow: "Customer feedback", title: "What customers say" } },
  { type: "faq", label: "FAQ", description: "Published FAQs, optionally one category.", fields: [eyebrow, title, { key: "category", label: "FAQ category", kind: "text", hint: "Leave blank for all categories (e.g. films, care, legal)" }], defaults: { eyebrow: "Questions", title: "Frequently asked", category: "" } },
  { type: "locations", label: "Locations", description: "Active locations with hours and maps.", fields: [eyebrow, title], defaults: { eyebrow: "Visit", title: "Locations & hours" } },
  { type: "cta", label: "Call to action", description: "Closing banner with buttons.", fields: [title, body, { key: "primaryCta", label: "Primary button", kind: "cta" }, { key: "secondaryCta", label: "Secondary button", kind: "cta" }], defaults: { title: "Ready when you are", body: "Get a price in under two minutes.", primaryCta: { label: "Start my quote", href: "/quote" }, secondaryCta: { label: "", href: "" } } },
  { type: "features", label: "Features", description: "Grid of short feature cards.", fields: [eyebrow, title, { key: "items", label: "Features", kind: "items" }], defaults: { eyebrow: "", title: "Why choose us", items: [{ title: "Feature", body: "Describe the benefit." }] } },
  { type: "richText", label: "Rich text", description: "Free-form text (Markdown headings, lists and links).", fields: [{ ...title, required: false }, { key: "body", label: "Body (Markdown)", kind: "markdown" }, { key: "notice", label: "Notice", kind: "text", hint: "Optional highlighted note shown above the text" }], defaults: { title: "", body: "", notice: "" } },
];

export function sectionDef(type: string) {
  return SECTION_LIBRARY.find((s) => s.type === type);
}

export type CmsSectionValue = { id: string; type: string; props: Record<string, unknown> };

const SAFE_HREF = /^(\/|#|https?:\/\/|tel:|mailto:)/;
const SAFE_IMAGE = /^(\/|https:\/\/)/;

/**
 * Coerces section props to the shapes the site expects and reports problems.
 * Unknown section types and unknown props are dropped.
 */
export function sanitizeSections(raw: unknown): { sections: CmsSectionValue[]; errors: string[] } {
  const errors: string[] = [];
  if (!Array.isArray(raw)) return { sections: [], errors: ["Sections must be a list."] };
  if (raw.length > 40) errors.push("A page can have at most 40 sections.");
  const out: CmsSectionValue[] = [];
  raw.slice(0, 40).forEach((r, i) => {
    const s = r as { id?: unknown; type?: unknown; props?: unknown };
    const def = sectionDef(String(s?.type ?? ""));
    if (!def) {
      errors.push(`Section ${i + 1}: unknown type “${String(s?.type)}”.`);
      return;
    }
    const src = (s.props && typeof s.props === "object" ? s.props : {}) as Record<string, unknown>;
    const props: Record<string, unknown> = {};
    const where = `Section ${i + 1} (${def.label})`;
    const str = (v: unknown, max = 5000) => (typeof v === "string" ? v.trim().slice(0, max) : typeof v === "number" ? String(v) : "");
    for (const f of def.fields) {
      const v = src[f.key];
      switch (f.kind) {
        case "boolean":
          props[f.key] = v === true || v === "true" || v === "on";
          break;
        case "cta": {
          const c = (v && typeof v === "object" ? v : {}) as { label?: unknown; href?: unknown };
          const label = str(c.label, 80);
          const href = str(c.href, 500);
          if (label && !href) errors.push(`${where}: “${f.label}” needs a link.`);
          if (href && !SAFE_HREF.test(href)) errors.push(`${where}: “${f.label}” link must start with /, https://, tel: or mailto:.`);
          props[f.key] = { label, href };
          break;
        }
        case "bullets":
          props[f.key] = (Array.isArray(v) ? v : []).map((x) => str(x, 300)).filter(Boolean).slice(0, 12);
          break;
        case "items":
          props[f.key] = (Array.isArray(v) ? v : [])
            .map((x) => {
              const it = (x && typeof x === "object" ? x : {}) as { title?: unknown; body?: unknown };
              return { title: str(it.title, 160), body: str(it.body, 1000) };
            })
            .filter((x) => x.title || x.body)
            .slice(0, 12);
          break;
        case "image": {
          const url = str(v, 500);
          if (url && !SAFE_IMAGE.test(url)) errors.push(`${where}: “${f.label}” must be a media library image or an https:// URL.`);
          props[f.key] = url;
          break;
        }
        case "select": {
          const val = str(v, 80);
          props[f.key] = f.options?.some((o) => o.value === val) ? val : (f.options?.[0]?.value ?? "");
          break;
        }
        default:
          props[f.key] = str(v, f.kind === "text" ? 300 : 10000);
      }
      if (f.required && !props[f.key]) errors.push(`${where}: “${f.label}” is required.`);
    }
    const id = typeof s.id === "string" && /^[\w-]{1,40}$/.test(s.id) ? s.id : `s${Date.now().toString(36)}${i}`;
    out.push({ id, type: def.type, props });
  });
  const seen = new Set<string>();
  for (const s of out) {
    if (seen.has(s.id)) s.id = `${s.id}-${Math.random().toString(36).slice(2, 6)}`;
    seen.add(s.id);
  }
  return { sections: out, errors };
}
