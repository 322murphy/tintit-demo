"use client";

import Link from "next/link";
import { Bookmark, X } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { deleteCustomerView, saveCustomerView } from "./actions";

export function SavedViews({ views, currentQuery }: { views: { id: string; name: string; query: string }[]; currentQuery: string }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <span className="text-xs font-medium uppercase tracking-wide text-faint">Saved views</span>
      {views.length === 0 ? <span className="text-xs text-muted">None yet — filter the list, then save it.</span> : null}
      {views.map((v) => {
        const active = v.query === currentQuery;
        return (
          <span key={v.id} className={cn("inline-flex items-center rounded-full border text-xs", active ? "border-brand bg-brand/10" : "border-border bg-surface")}>
            <Link href={`/admin/customers?${v.query}`} className="py-1 pl-3 pr-1 font-medium text-fg hover:underline" aria-current={active ? "true" : undefined}>
              {v.name}
            </Link>
            <ActionForm action={deleteCustomerView} showStatus={false}>
              <input type="hidden" name="id" value={v.id} />
              <button
                type="submit"
                className="mr-1 rounded-full p-1 text-muted hover:bg-surface-2 hover:text-danger"
                aria-label={`Delete saved view ${v.name}`}
                onClick={(e) => {
                  if (!window.confirm(`Delete the saved view “${v.name}”?`)) e.preventDefault();
                }}
              >
                <X className="size-3" />
              </button>
            </ActionForm>
          </span>
        );
      })}
      {currentQuery ? (
        <Dialog
          title="Save this view"
          description="Saves the current search and filters so you can return to them in one click."
          triggerVariant="ghost"
          triggerSize="xs"
          trigger={
            <>
              <Bookmark className="size-3.5" aria-hidden /> Save view
            </>
          }
        >
          {(close) => (
            <ActionForm action={saveCustomerView} onSuccess={close}>
              {(state) => (
                <div className="space-y-3">
                  <input type="hidden" name="query" value={currentQuery} />
                  <Input label="View name" name="name" required maxLength={60} placeholder="e.g. Fleet customers with balance" error={fieldError(state, "name")} />
                  <p className="text-xs text-muted">
                    Filters: <code className="rounded bg-surface-2 px-1">{currentQuery}</code>
                  </p>
                  <SubmitButton size="sm">Save view</SubmitButton>
                </div>
              )}
            </ActionForm>
          )}
        </Dialog>
      ) : null}
    </div>
  );
}
