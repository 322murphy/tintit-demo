"use client";

import { CheckCheck, Circle, CircleDot } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { markAllRead, markNotificationRead } from "./actions";

export function MarkAllReadButton({ disabled }: { disabled: boolean }) {
  return (
    <ActionForm action={markAllRead} showStatus={false}>
      <SubmitButton size="sm" variant="outline" disabled={disabled} pendingLabel="Marking…">
        <CheckCheck className="size-4" aria-hidden /> Mark all read
      </SubmitButton>
    </ActionForm>
  );
}

export function ToggleReadButton({ id, read }: { id: string; read: boolean }) {
  return (
    <ActionForm action={markNotificationRead} showStatus={false}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="unread" value={read ? "true" : "false"} />
      <SubmitButton size="xs" variant="ghost">
        {read ? <Circle className="size-3.5" aria-hidden /> : <CircleDot className="size-3.5 text-brand" aria-hidden />}
        <span className="sr-only sm:not-sr-only">{read ? "Mark unread" : "Mark read"}</span>
      </SubmitButton>
    </ActionForm>
  );
}
