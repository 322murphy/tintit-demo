"use client";

import { Trash2 } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Input } from "@/components/ui/field";
import { deleteReportViewAction, saveReportViewAction } from "./actions";

export function SaveViewForm({ reportKey, query, defaultName }: { reportKey: string; query: string; defaultName: string }) {
  return (
    <ActionForm action={saveReportViewAction} resetOnSuccess>
      {(state) => (
        <div className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="reportKey" value={reportKey} />
          <input type="hidden" name="query" value={query} />
          <Input name="name" label="Save these filters as" defaultValue={defaultName} required error={fieldError(state, "name")} wrapperClassName="min-w-[220px] flex-1" />
          <SubmitButton size="md" variant="outline" pendingLabel="Saving…">
            Save view
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function DeleteViewButton({ id, name }: { id: string; name: string }) {
  return (
    <ActionForm action={deleteReportViewAction} showStatus={false}>
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="rounded p-1.5 text-muted hover:bg-surface-2 hover:text-danger" aria-label={`Delete saved report ${name}`} onClick={(e) => !window.confirm(`Delete “${name}”?`) && e.preventDefault()}>
        <Trash2 className="size-4" />
      </button>
    </ActionForm>
  );
}
