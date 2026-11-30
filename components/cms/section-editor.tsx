"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Copy, ExternalLink, Plus, Trash2, X } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Label, inputClass } from "@/components/ui/field";
import { Badge } from "@/components/ui/primitives";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MediaPicker, type MediaOption } from "./media-picker";
import { SECTION_LIBRARY, sectionDef, type CmsSectionValue, type FieldDef } from "./section-library";
import { saveDraftAction } from "@/app/admin/cms/actions";

const newId = () => `s${Math.random().toString(36).slice(2, 10)}`;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function summary(s: CmsSectionValue) {
  const t = s.props.title;
  return typeof t === "string" && t ? t : (sectionDef(s.type)?.description ?? "");
}

function StringList({ id, value, onChange, max = 12 }: { id: string; value: string[]; onChange: (v: string[]) => void; max?: number }) {
  return (
    <div className="space-y-1.5">
      {value.map((v, i) => (
        <div key={i} className="flex gap-1.5">
          <input id={i === 0 ? id : undefined} value={v} onChange={(e) => onChange(value.map((x, j) => (j === i ? e.target.value : x)))} className={inputClass} aria-label={`Bullet ${i + 1}`} />
          <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} className="rounded p-2 text-muted hover:bg-danger-bg hover:text-danger" aria-label={`Remove bullet ${i + 1}`}>
            <X className="size-4" />
          </button>
        </div>
      ))}
      {value.length < max ? (
        <button type="button" onClick={() => onChange([...value, ""])} className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-fg">
          <Plus className="size-3.5" aria-hidden /> Add bullet
        </button>
      ) : null}
    </div>
  );
}

type Item = { title: string; body: string };

function ItemList({ value, onChange }: { value: Item[]; onChange: (v: Item[]) => void }) {
  const set = (i: number, patch: Partial<Item>) => onChange(value.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= value.length) return;
    const next = [...value];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  return (
    <div className="space-y-2">
      {value.map((it, i) => (
        <div key={i} className="rounded-lg border border-border p-2">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs font-medium text-muted">Item {i + 1}</span>
            <span className="flex">
              <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="rounded p-1 text-muted hover:bg-surface-2 disabled:opacity-30" aria-label="Move item up">
                <ArrowUp className="size-3.5" />
              </button>
              <button type="button" onClick={() => move(i, 1)} disabled={i === value.length - 1} className="rounded p-1 text-muted hover:bg-surface-2 disabled:opacity-30" aria-label="Move item down">
                <ArrowDown className="size-3.5" />
              </button>
              <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} className="rounded p-1 text-muted hover:bg-danger-bg hover:text-danger" aria-label="Remove item">
                <Trash2 className="size-3.5" />
              </button>
            </span>
          </div>
          <input value={it.title} onChange={(e) => set(i, { title: e.target.value })} placeholder="Title" className={cn(inputClass, "mb-1.5")} aria-label={`Item ${i + 1} title`} />
          <textarea value={it.body} onChange={(e) => set(i, { body: e.target.value })} placeholder="Text" rows={2} className={inputClass} aria-label={`Item ${i + 1} text`} />
        </div>
      ))}
      {value.length < 12 ? (
        <button type="button" onClick={() => onChange([...value, { title: "", body: "" }])} className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-fg">
          <Plus className="size-3.5" aria-hidden /> Add item
        </button>
      ) : null}
    </div>
  );
}

function FieldEditor({ f, value, onChange, media, sid }: { f: FieldDef; value: unknown; onChange: (v: unknown) => void; media: MediaOption[]; sid: string }) {
  const id = `${sid}-${f.key}`;
  switch (f.kind) {
    case "text":
      return (
        <div>
          <Label htmlFor={id} required={f.required}>{f.label}</Label>
          <input id={id} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} className={inputClass} />
          {f.hint ? <p className="mt-1 text-xs text-muted">{f.hint}</p> : null}
        </div>
      );
    case "textarea":
    case "markdown":
      return (
        <div className="sm:col-span-2">
          <Label htmlFor={id}>{f.label}</Label>
          <textarea id={id} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} rows={f.kind === "markdown" ? 10 : 3} className={cn(inputClass, f.kind === "markdown" && "font-mono text-[13px]")} />
          {f.kind === "markdown" ? <p className="mt-1 text-xs text-muted">Use ## for headings, - for lists, **bold** and [link text](/path).</p> : null}
        </div>
      );
    case "image":
      return (
        <div className="sm:col-span-2">
          <MediaPicker id={id} label={f.label} media={media} value={String(value ?? "")} onChange={onChange} />
        </div>
      );
    case "boolean":
      return (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-[var(--brand)]" />
          {f.label}
        </label>
      );
    case "select":
      return (
        <div>
          <Label htmlFor={id}>{f.label}</Label>
          <select id={id} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} className={inputClass}>
            {f.options?.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      );
    case "cta": {
      const c = (value && typeof value === "object" ? value : { label: "", href: "" }) as { label?: string; href?: string };
      return (
        <fieldset className="sm:col-span-2">
          <legend className="mb-1 text-sm font-medium">{f.label}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            <input value={c.label ?? ""} onChange={(e) => onChange({ ...c, label: e.target.value })} placeholder="Button label" className={inputClass} aria-label={`${f.label} label`} />
            <input value={c.href ?? ""} onChange={(e) => onChange({ ...c, href: e.target.value })} placeholder="/quote, https://…, tel:…" className={inputClass} aria-label={`${f.label} link`} />
          </div>
        </fieldset>
      );
    }
    case "bullets":
      return (
        <div className="sm:col-span-2">
          <Label htmlFor={id}>{f.label}</Label>
          <StringList id={id} value={Array.isArray(value) ? (value as string[]) : []} onChange={onChange} />
        </div>
      );
    case "items":
      return (
        <div className="sm:col-span-2">
          <p className="mb-1 text-sm font-medium">{f.label}</p>
          <ItemList value={Array.isArray(value) ? (value as Item[]) : []} onChange={onChange} />
        </div>
      );
  }
}

/**
 * Visual section editor for a CMS page draft. Edits happen locally; “Save draft”
 * posts the whole list as JSON. Publishing copies the saved draft live.
 */
export function SectionEditor({
  pageId,
  initial,
  media,
  previewHref,
  canEdit,
  publishControls,
}: {
  pageId: string;
  initial: CmsSectionValue[];
  media: MediaOption[];
  previewHref: string;
  canEdit: boolean;
  publishControls?: React.ReactNode;
}) {
  const [sections, setSections] = useState<CmsSectionValue[]>(() => clone(initial));
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState("");
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(initial));
  const json = useMemo(() => JSON.stringify(sections), [sections]);
  const dirty = json !== savedJson;

  const update = (i: number, key: string, v: unknown) => setSections(sections.map((s, j) => (j === i ? { ...s, props: { ...s.props, [key]: v } } : s)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= sections.length) return;
    const next = [...sections];
    [next[i], next[j]] = [next[j], next[i]];
    setSections(next);
  };
  const add = (type: string) => {
    const def = sectionDef(type);
    if (!def) return;
    const s = { id: newId(), type, props: clone(def.defaults) };
    setSections([...sections, s]);
    setOpen(s.id);
    setAdding("");
  };

  return (
    <div className="space-y-4">
      <div className="sticky top-14 z-10 flex flex-wrap items-start gap-2 rounded-xl border border-border bg-surface/95 p-3 backdrop-blur">
        {canEdit ? (
          <ActionForm action={saveDraftAction} onSuccess={() => setSavedJson(json)} className="max-w-md">
            <input type="hidden" name="id" value={pageId} />
            <input type="hidden" name="sections" value={json} />
            <SubmitButton size="sm" disabled={!dirty} pendingLabel="Saving…">
              Save draft
            </SubmitButton>
          </ActionForm>
        ) : null}
        <a href={previewHref} target="_blank" rel="noopener noreferrer" className={buttonClass("outline", "sm")} title={dirty ? "Save the draft first to preview your latest changes" : undefined}>
          <ExternalLink className="size-4" aria-hidden /> Preview
        </a>
        <span className="flex h-8 items-center">{dirty ? <Badge tone="warning">Unsaved changes</Badge> : <Badge tone="neutral">All changes saved</Badge>}</span>
        <span className="ml-auto flex flex-wrap items-start gap-2">{dirty ? <span className="flex h-8 items-center text-xs text-muted">Save the draft before publishing</span> : publishControls}</span>
      </div>

      {sections.length === 0 ? <p className="rounded-xl border border-dashed border-border-strong px-6 py-10 text-center text-sm text-muted">No sections yet. Add one below.</p> : null}

      <ol className="space-y-3">
        {sections.map((s, i) => {
          const def = sectionDef(s.type);
          const isOpen = open === s.id;
          return (
            <li key={s.id} className="rounded-xl border border-border bg-surface">
              <div className="flex flex-wrap items-center gap-2 px-3 py-2">
                <button type="button" onClick={() => setOpen(isOpen ? null : s.id)} className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={isOpen}>
                  {isOpen ? <ChevronDown className="size-4 shrink-0" aria-hidden /> : <ChevronRight className="size-4 shrink-0" aria-hidden />}
                  <span className="w-6 shrink-0 text-xs tabular text-muted">{i + 1}</span>
                  <Badge tone="brand">{def?.label ?? s.type}</Badge>
                  <span className="truncate text-sm">{summary(s)}</span>
                </button>
                {canEdit ? (
                  <span className="flex">
                    <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="rounded p-1.5 text-muted hover:bg-surface-2 disabled:opacity-30" aria-label="Move section up">
                      <ArrowUp className="size-4" />
                    </button>
                    <button type="button" onClick={() => move(i, 1)} disabled={i === sections.length - 1} className="rounded p-1.5 text-muted hover:bg-surface-2 disabled:opacity-30" aria-label="Move section down">
                      <ArrowDown className="size-4" />
                    </button>
                    <button type="button" onClick={() => setSections([...sections.slice(0, i + 1), { ...clone(s), id: newId() }, ...sections.slice(i + 1)])} className="rounded p-1.5 text-muted hover:bg-surface-2" aria-label="Duplicate section">
                      <Copy className="size-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm(`Remove the ${def?.label ?? s.type} section?`)) setSections(sections.filter((_, j) => j !== i));
                      }}
                      className="rounded p-1.5 text-muted hover:bg-danger-bg hover:text-danger"
                      aria-label="Remove section"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </span>
                ) : null}
              </div>
              {isOpen && def ? (
                <fieldset disabled={!canEdit} className="grid gap-4 border-t border-border px-4 py-4 sm:grid-cols-2">
                  <p className="text-xs text-muted sm:col-span-2">{def.description}</p>
                  {def.fields.map((f) => (
                    <FieldEditor key={f.key} f={f} sid={s.id} value={s.props[f.key]} onChange={(v) => update(i, f.key, v)} media={media} />
                  ))}
                </fieldset>
              ) : null}
            </li>
          );
        })}
      </ol>

      {canEdit ? (
        <div className="flex flex-wrap items-end gap-2 rounded-xl border border-dashed border-border-strong p-3">
          <div className="min-w-[220px] flex-1">
            <Label htmlFor="add-section">Add a section</Label>
            <select id="add-section" value={adding} onChange={(e) => setAdding(e.target.value)} className={inputClass}>
              <option value="">Choose a section type…</option>
              {SECTION_LIBRARY.map((d) => (
                <option key={d.type} value={d.type}>
                  {d.label} — {d.description}
                </option>
              ))}
            </select>
          </div>
          <button type="button" disabled={!adding} onClick={() => add(adding)} className={buttonClass("secondary", "md")}>
            <Plus className="size-4" aria-hidden /> Add
          </button>
        </div>
      ) : null}
    </div>
  );
}
