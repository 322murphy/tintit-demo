"use client";

import { useState } from "react";
import { ImageIcon, X } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Field, inputClass } from "@/components/ui/field";
import { cn } from "@/lib/utils";

export type MediaOption = { id: string; url: string; alt: string; folder: string };

/**
 * Image field: paste a path/URL or pick from the media library. Works as an
 * uncontrolled form input (name) or controlled (value + onChange).
 */
export function MediaPicker({
  name,
  label,
  media,
  value,
  defaultValue,
  onChange,
  error,
  hint,
  id,
}: {
  name?: string;
  label?: string;
  media: MediaOption[];
  value?: string;
  defaultValue?: string;
  onChange?: (v: string) => void;
  error?: string;
  hint?: React.ReactNode;
  id?: string;
}) {
  const [inner, setInner] = useState(defaultValue ?? "");
  const current = value ?? inner;
  const set = (v: string) => {
    if (value === undefined) setInner(v);
    onChange?.(v);
  };
  const fid = id ?? name ?? `media-${label ?? "image"}`;
  const [filter, setFilter] = useState("");
  const shown = media.filter((m) => !filter || m.folder === filter);
  const folders = Array.from(new Set(media.map((m) => m.folder)));
  return (
    <Field label={label} name={fid} error={error} hint={hint ?? "Choose from the media library or paste a /path or https:// URL."}>
      <div className="flex items-start gap-2">
        <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-surface-2">
          {current ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={current} alt="" className="size-full object-cover" />
          ) : (
            <ImageIcon className="size-4 text-faint" aria-hidden />
          )}
        </div>
        <input id={fid} name={name} value={current} onChange={(e) => set(e.target.value)} className={cn(inputClass, "flex-1")} placeholder="/api/media/… or https://…" aria-invalid={error ? true : undefined} />
        {current ? (
          <button type="button" className="mt-1.5 rounded p-1 text-muted hover:bg-surface-2 hover:text-fg" onClick={() => set("")} aria-label="Clear image">
            <X className="size-4" />
          </button>
        ) : null}
        <Dialog trigger="Library" title="Media library" description="Select an image. Upload new images in Website CMS → Media." size="xl" triggerClassName="mt-1">
          {(close) => (
            <div>
              {folders.length > 1 ? (
                <div className="mb-3 flex flex-wrap gap-1">
                  {["", ...folders].map((f) => (
                    <button key={f || "all"} type="button" onClick={() => setFilter(f)} className={cn("rounded-full px-2.5 py-1 text-xs", filter === f ? "bg-brand text-brand-ink" : "bg-surface-3 text-muted hover:text-fg")}>
                      {f || "All"}
                    </button>
                  ))}
                </div>
              ) : null}
              {shown.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted">No images yet. Upload images in Website CMS → Media.</p>
              ) : (
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {shown.map((m) => (
                    <li key={m.id}>
                      <button
                        type="button"
                        onClick={() => {
                          set(m.url);
                          close();
                        }}
                        className={cn("group block w-full overflow-hidden rounded-lg border text-left focus-visible:outline-2", current === m.url ? "border-brand ring-2 ring-brand/40" : "border-border hover:border-border-strong")}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={m.url} alt={m.alt} className="aspect-video w-full object-cover" loading="lazy" />
                        <span className="block truncate px-2 py-1 text-xs text-muted">{m.alt || m.url}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Dialog>
      </div>
    </Field>
  );
}
