"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, BellRing, CheckCheck, Loader2, Lock, Mail, MessageSquare, RotateCcw, Send, StickyNote, X } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Dialog } from "@/components/ui/dialog";
import { Input, inputClass } from "@/components/ui/field";
import { buttonClass } from "@/components/ui/button";
import type { ActionState } from "@/lib/action";
import { cn } from "@/lib/utils";
import { assignConversationAction, markReadAction, sendInboxMessage, setConversationStatusAction, setFollowUpAction } from "./actions";

export type ComposerTemplate = { key: string; name: string; channel: "email" | "sms"; subject: string | null; body: string };
type Consent = { ok: boolean; reason: string | null };

const RESULT_TONE: Record<string, string> = {
  sent: "bg-success-bg text-success",
  delivered: "bg-success-bg text-success",
  queued: "bg-info-bg text-info",
  not_configured: "bg-warning-bg text-warning",
  test_mode: "bg-info-bg text-info",
  blocked_consent: "bg-danger-bg text-danger",
  failed: "bg-danger-bg text-danger",
};

export function Composer({
  conversationId,
  hasCustomer,
  canSend,
  email,
  phone,
  consent,
  templates,
  preferred,
}: {
  conversationId: string;
  hasCustomer: boolean;
  canSend: boolean;
  email: string | null;
  phone: string | null;
  consent: { sms: Consent; email: Consent };
  templates: ComposerTemplate[];
  preferred: "sms" | "email";
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(sendInboxMessage, { ok: false } as ActionState);
  const [channel, setChannel] = useState<"sms" | "email" | "note">(hasCustomer ? preferred : "note");
  const [body, setBody] = useState("");
  const [subject, setSubject] = useState("");
  const [templateKey, setTemplateKey] = useState("");
  const last = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!state.at || state.at === last.current) return;
    last.current = state.at;
    if (state.ok) {
      setBody("");
      setSubject("");
      setTemplateKey("");
    }
    router.refresh();
  }, [state, router]);

  if (!canSend) return <p className="border-t border-border px-4 py-3 text-sm text-muted">You have read-only access to the inbox.</p>;

  const missing = channel === "sms" ? !phone : channel === "email" ? !email : false;
  const blocked = channel === "sms" ? !consent.sms.ok : channel === "email" ? !consent.email.ok : false;
  const blockReason = channel === "sms" ? consent.sms.reason : consent.email.reason;
  const available = templates.filter((t) => t.channel === channel);
  const status = typeof state.data?.status === "string" ? state.data.status : state.ok ? (channel === "note" ? "note" : "sent") : null;

  return (
    <form action={formAction} className="border-t border-border bg-surface p-3" noValidate>
      <input type="hidden" name="conversationId" value={conversationId} />
      <input type="hidden" name="channel" value={channel} />
      <input type="hidden" name="templateKey" value={templateKey} />
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border border-border-strong p-0.5" role="radiogroup" aria-label="Channel">
          {(
            [
              { k: "sms", label: "SMS", icon: MessageSquare, disabled: !hasCustomer },
              { k: "email", label: "Email", icon: Mail, disabled: !hasCustomer },
              { k: "note", label: "Internal note", icon: StickyNote, disabled: false },
            ] as const
          ).map((c) => (
            <button
              key={c.k}
              type="button"
              role="radio"
              aria-checked={channel === c.k}
              disabled={c.disabled}
              onClick={() => {
                setChannel(c.k);
                setTemplateKey("");
              }}
              className={cn("inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs disabled:opacity-40", channel === c.k ? (c.k === "note" ? "bg-warning-bg font-semibold text-warning" : "bg-surface-3 font-semibold") : "text-muted hover:text-fg")}
            >
              <c.icon className="size-3.5" aria-hidden /> {c.label}
            </button>
          ))}
        </div>
        {channel !== "note" ? (
          <select
            aria-label="Insert template"
            value={templateKey}
            onChange={(e) => {
              const t = available.find((x) => x.key === e.target.value);
              setTemplateKey(e.target.value);
              if (t) {
                setBody(t.body);
                if (t.subject) setSubject(t.subject);
              }
            }}
            className="h-8 max-w-[220px] rounded-lg border border-border-strong bg-surface px-2 text-xs"
          >
            <option value="">{available.length ? "Insert template…" : "No templates for this channel"}</option>
            {available.map((t) => (
              <option key={t.key} value={t.key}>
                {t.name}
              </option>
            ))}
          </select>
        ) : null}
        <span className="ml-auto text-xs text-faint">{channel === "sms" ? `${body.length}/1600` : null}</span>
      </div>
      {channel !== "note" && (missing || blocked) ? (
        <p className="mb-2 flex items-start gap-1.5 rounded-lg bg-danger-bg px-3 py-1.5 text-xs text-danger" role="alert">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {missing ? `No ${channel === "sms" ? "mobile number" : "email address"} on file.` : `Blocked: ${blockReason} The message will be logged but not sent.`}
        </p>
      ) : null}
      {channel === "note" ? (
        <p className="mb-2 flex items-center gap-1.5 text-xs text-warning">
          <Lock className="size-3.5" aria-hidden /> Only your team can see internal notes.
        </p>
      ) : null}
      {channel === "email" ? <input name="subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" aria-label="Subject" maxLength={200} className={cn(inputClass, "mb-2 py-1.5")} /> : null}
      <textarea
        name="body"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={3}
        maxLength={4000}
        required
        aria-label={channel === "note" ? "Internal note" : "Message"}
        aria-invalid={fieldError(state, "body") ? true : undefined}
        placeholder={channel === "note" ? "Add a note for your team…" : channel === "sms" ? "Write a text message…" : "Write an email…"}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") e.currentTarget.form?.requestSubmit();
        }}
        className={cn(inputClass, "resize-y", channel === "note" && "border-warning/50 bg-warning-bg/40")}
      />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="min-h-5 text-xs" aria-live="polite">
          {state.at && !state.ok && state.error ? <span className="rounded px-2 py-1 text-danger">{fieldError(state, "body") ?? state.error}</span> : null}
          {state.at && state.ok && status ? <span className={cn("rounded px-2 py-1", RESULT_TONE[status] ?? "bg-success-bg text-success")}>{state.message}</span> : null}
        </div>
        <button type="submit" disabled={pending || !body.trim() || missing} className={buttonClass(channel === "note" ? "secondary" : "primary", "sm")}>
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : channel === "note" ? <StickyNote className="size-4" aria-hidden /> : <Send className="size-4" aria-hidden />}
          {channel === "note" ? "Add note" : "Send"}
          <span className="hidden text-[10px] opacity-60 sm:inline">⌘↵</span>
        </button>
      </div>
    </form>
  );
}

export function AssignSelect({ conversationId, staff, current }: { conversationId: string; staff: { id: string; name: string }[]; current: string | null }) {
  return (
    <ActionForm action={assignConversationAction} showStatus={false}>
      <input type="hidden" name="conversationId" value={conversationId} />
      <label className="sr-only" htmlFor={`assign-${conversationId}`}>
        Assign conversation
      </label>
      <select
        id={`assign-${conversationId}`}
        name="assignedTo"
        defaultValue={current ?? ""}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className="h-8 max-w-[160px] rounded-lg border border-border-strong bg-surface px-2 text-xs"
      >
        <option value="">Unassigned</option>
        {staff.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </ActionForm>
  );
}

export function StatusToggle({ conversationId, status }: { conversationId: string; status: "open" | "closed" }) {
  return (
    <ActionForm action={setConversationStatusAction} showStatus={false}>
      <input type="hidden" name="conversationId" value={conversationId} />
      <input type="hidden" name="status" value={status === "open" ? "closed" : "open"} />
      <SubmitButton size="xs" variant={status === "open" ? "outline" : "secondary"}>
        {status === "open" ? (
          <>
            <X className="size-3.5" aria-hidden /> Close
          </>
        ) : (
          <>
            <RotateCcw className="size-3.5" aria-hidden /> Reopen
          </>
        )}
      </SubmitButton>
    </ActionForm>
  );
}

export function MarkReadButton({ conversationId }: { conversationId: string }) {
  return (
    <ActionForm action={markReadAction} showStatus={false}>
      <input type="hidden" name="conversationId" value={conversationId} />
      <SubmitButton size="xs" variant="ghost">
        <CheckCheck className="size-3.5" aria-hidden /> Mark read
      </SubmitButton>
    </ActionForm>
  );
}

export function FollowUpDialog({ conversationId, currentLabel, defaultValue }: { conversationId: string; currentLabel: string | null; defaultValue: string }) {
  return (
    <Dialog
      title="Follow-up reminder"
      description="Creates a task for the assigned teammate (or you) at the chosen time."
      triggerVariant={currentLabel ? "secondary" : "ghost"}
      triggerSize="xs"
      trigger={
        <>
          <BellRing className="size-3.5" aria-hidden /> {currentLabel ?? "Remind me"}
        </>
      }
    >
      {(close) => (
        <ActionForm action={setFollowUpAction} onSuccess={close}>
          {(state) => (
            <div className="space-y-3">
              <input type="hidden" name="conversationId" value={conversationId} />
              <Input label="Follow up at" name="followUpAt" type="datetime-local" defaultValue={defaultValue} error={fieldError(state, "followUpAt")} />
              <Input label="Note (optional)" name="note" maxLength={120} placeholder="e.g. Check if they picked a shade" />
              <div className="flex flex-wrap gap-2">
                <SubmitButton size="sm">Set reminder</SubmitButton>
                {currentLabel ? (
                  <SubmitButton size="sm" variant="ghost" name="clear" value="true">
                    Clear reminder
                  </SubmitButton>
                ) : null}
              </div>
            </div>
          )}
        </ActionForm>
      )}
    </Dialog>
  );
}
