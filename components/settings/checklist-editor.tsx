"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Checkbox, Input, Select } from "@/components/ui/field";
import { saveInspectionTemplate } from "@/app/admin/settings/templates/actions";

type Item = { key: string; label: string; required: boolean };
type Template = { id: string; name: string; kind: "checkin" | "qc"; appliesTo: "automotive" | "architectural"; items: Item[]; isActive: boolean };

/** Inspection checklist editor: add, remove, reorder and require items; serializes to JSON. */
export function ChecklistEditor({ template, disabled }: { template?: Template; disabled?: boolean }) {
  const [items, setItems] = useState<Item[]>(template?.items ?? []);
  const update = (i: number, patch: Partial<Item>) => setItems(items.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    setItems(next);
  };
  return (
    <ActionForm action={saveInspectionTemplate} successMessage="Saved." resetOnSuccess={!template}>
      {(state) => (
        <fieldset disabled={disabled} className="space-y-4">
          {template ? <input type="hidden" name="id" value={template.id} /> : null}
          <input type="hidden" name="items" value={JSON.stringify(items)} />
          <div className="grid gap-4 sm:grid-cols-3">
            <Input label="Checklist name" name="name" required defaultValue={template?.name ?? ""} error={fieldError(state, "name")} />
            <Select label="Type" name="kind" defaultValue={template?.kind ?? "qc"} options={[{ value: "checkin", label: "Check-in" }, { value: "qc", label: "Quality inspection" }]} />
            <Select label="Applies to" name="appliesTo" defaultValue={template?.appliesTo ?? "automotive"} options={[{ value: "automotive", label: "Automotive" }, { value: "architectural", label: "Residential / commercial" }]} />
          </div>
          <div>
            <p className="mb-2 text-sm font-medium">Items</p>
            {items.length === 0 ? <p className="mb-2 text-sm text-muted">No items yet.</p> : null}
            <ol className="space-y-2">
              {items.map((it, i) => (
                <li key={i} className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2">
                  <span className="w-6 text-center text-xs tabular text-muted">{i + 1}</span>
                  <input aria-label={`Item ${i + 1} label`} value={it.label} onChange={(e) => update(i, { label: e.target.value })} className="h-8 min-w-[200px] flex-1 rounded-md border border-border-strong bg-surface px-2 text-sm" placeholder="What the installer checks" />
                  <label className="flex items-center gap-1.5 text-xs">
                    <input type="checkbox" checked={it.required} onChange={(e) => update(i, { required: e.target.checked })} className="size-4 accent-[var(--brand)]" /> Required
                  </label>
                  <span className="flex">
                    <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="rounded p-1 text-muted hover:bg-surface-2 disabled:opacity-30" aria-label="Move up">
                      <ArrowUp className="size-4" />
                    </button>
                    <button type="button" onClick={() => move(i, 1)} disabled={i === items.length - 1} className="rounded p-1 text-muted hover:bg-surface-2 disabled:opacity-30" aria-label="Move down">
                      <ArrowDown className="size-4" />
                    </button>
                    <button type="button" onClick={() => setItems(items.filter((_, j) => j !== i))} className="rounded p-1 text-muted hover:bg-danger-bg hover:text-danger" aria-label="Remove item">
                      <Trash2 className="size-4" />
                    </button>
                  </span>
                </li>
              ))}
            </ol>
            <button type="button" onClick={() => setItems([...items, { key: "", label: "", required: true }])} className="mt-2 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-fg hover:bg-surface-2">
              <Plus className="size-4" aria-hidden /> Add item
            </button>
            {fieldError(state, "items") ? <p className="mt-1 text-xs font-medium text-danger">{fieldError(state, "items")}</p> : null}
          </div>
          <Checkbox name="isActive" label="Active" defaultChecked={template?.isActive ?? true} />
          {!disabled ? <SubmitButton pendingLabel="Saving…">{template ? "Save checklist" : "Create checklist"}</SubmitButton> : null}
        </fieldset>
      )}
    </ActionForm>
  );
}
