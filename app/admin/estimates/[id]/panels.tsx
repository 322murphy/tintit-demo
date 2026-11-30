"use client";

import Link from "next/link";
import { useState } from "react";
import { CheckCircle2, Link2, PenLine, Send, ThumbsDown, AlertTriangle, XCircle, Info } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Input, Textarea } from "@/components/ui/field";
import { Alert } from "@/components/ui/primitives";
import { CopyField } from "@/components/crm/copy-button";
import { ConfirmSubmitButton } from "@/components/crm/confirm-submit";
import { LineItemsEditor, type EditorOptionInit } from "@/components/crm/line-items-editor";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { acceptOnBehalf, declineEstimateAction, generateEstimateLink, reviseEstimateAction, sendEstimateAction } from "../actions";

type DeliveryResult = { channel: string; status: string; error?: string | null };

const DELIVERY_COPY: Record<string, { tone: "success" | "warning" | "danger" | "info"; label: string; explain: string }> = {
  sent: { tone: "success", label: "Sent", explain: "Handed to the provider for delivery." },
  delivered: { tone: "success", label: "Delivered", explain: "The provider confirmed delivery." },
  queued: { tone: "info", label: "Queued", explain: "Waiting on the provider." },
  not_configured: { tone: "warning", label: "Provider not configured", explain: "Logged on the customer's timeline, not delivered. Connect the provider in Settings → Integrations, or copy the customer link and share it yourself." },
  test_mode: { tone: "info", label: "Test mode", explain: "Recorded only — automation is not live." },
  blocked_consent: { tone: "danger", label: "Blocked by consent", explain: "The customer has opted out of this channel." },
  failed: { tone: "danger", label: "Failed", explain: "The message could not be sent." },
};

export function DeliveryResults({ results }: { results: DeliveryResult[] }) {
  return (
    <ul className="space-y-2">
      {results.map((r) => {
        const c = DELIVERY_COPY[r.status] ?? { tone: "info" as const, label: r.status, explain: "" };
        const Icon = c.tone === "success" ? CheckCircle2 : c.tone === "danger" ? XCircle : c.tone === "warning" ? AlertTriangle : Info;
        return (
          <li key={r.channel} className={cn("flex items-start gap-2 rounded-lg px-3 py-2 text-sm", { success: "bg-success-bg text-success", warning: "bg-warning-bg text-warning", danger: "bg-danger-bg text-danger", info: "bg-info-bg text-info" }[c.tone])}>
            <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              <span className="font-semibold">{r.channel === "sms" ? "Text message" : "Email"}: {c.label}</span>
              <span className="block opacity-90">{r.error && r.status !== "not_configured" ? r.error : c.explain}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function SendDialog({ id, email, phone, smsBlocked, resend }: { id: string; email: string | null; phone: string | null; smsBlocked: string | null; resend: boolean }) {
  return (
    <Dialog
      title={resend ? "Resend estimate" : "Send estimate"}
      description="The customer gets a secure link to compare options, approve and pay the deposit online."
      triggerVariant="primary"
      trigger={
        <>
          <Send className="size-4" aria-hidden /> {resend ? "Resend" : "Send"}
        </>
      }
    >
      <ActionForm action={sendEstimateAction} showStatus>
        {(state) => (
          <div className="space-y-4">
            <input type="hidden" name="id" value={id} />
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-medium">Send by</legend>
              <Checkbox name="channels[]" value="email" label="Email" hint={email ?? "No email address on file"} defaultChecked={Boolean(email)} disabled={!email} />
              <Checkbox name="channels[]" value="sms" label="Text message" hint={smsBlocked ?? phone ?? "No mobile number on file"} defaultChecked={Boolean(phone) && !smsBlocked} disabled={!phone || Boolean(smsBlocked)} />
              {fieldError(state, "channels") ? <p className="text-xs text-danger">{fieldError(state, "channels")}</p> : null}
            </fieldset>
            {Array.isArray(state.data?.results) ? <DeliveryResults results={state.data.results as DeliveryResult[]} /> : null}
            {state.ok && typeof state.data?.link === "string" ? <CopyField label="Customer link" value={state.data.link} /> : null}
            <SubmitButton pendingLabel="Sending…">
              <Send className="size-4" aria-hidden /> Send now
            </SubmitButton>
          </div>
        )}
      </ActionForm>
    </Dialog>
  );
}

export function LinkDialog({ id }: { id: string }) {
  return (
    <Dialog
      title="Customer link"
      description="A secure, expiring link to this estimate. Anyone with the link can view and approve it."
      trigger={
        <>
          <Link2 className="size-4" aria-hidden /> Copy link
        </>
      }
    >
      <ActionForm action={generateEstimateLink} refresh={false}>
        {(state) => (
          <div className="space-y-4">
            <input type="hidden" name="id" value={id} />
            {state.ok && typeof state.data?.link === "string" ? <CopyField label="Link" value={state.data.link} /> : <p className="text-sm text-muted">Generate a fresh link to paste into an email, text or chat.</p>}
            <SubmitButton size="sm" variant="outline" pendingLabel="Generating…">
              {state.ok ? "Generate another" : "Generate link"}
            </SubmitButton>
          </div>
        )}
      </ActionForm>
    </Dialog>
  );
}

export function ReviseDialog({ id, version, options, taxRateBps, canApprove }: { id: string; version: number; options: EditorOptionInit[]; taxRateBps: number; canApprove: boolean }) {
  return (
    <Dialog
      size="xl"
      title={`Revise estimate (creates v${version + 1})`}
      description="Edit options and prices. The current version is kept in history; the customer sees the new version after you resend."
      trigger={
        <>
          <PenLine className="size-4" aria-hidden /> Revise
        </>
      }
    >
      {(close) => (
        <ActionForm action={reviseEstimateAction} onSuccess={close}>
          {(state) => (
            <div className="space-y-4">
              <input type="hidden" name="id" value={id} />
              {!canApprove ? <Alert tone="info">Lowering any existing price or increasing a discount requires manager approval (estimates.approve). Those changes will be rejected.</Alert> : null}
              <LineItemsEditor initial={options} taxRateBps={taxRateBps} error={fieldError(state, "options")} />
              <Textarea label="Reason for revision" name="reason" required placeholder="e.g. Customer added windshield; matched competitor quote (approved by Marcus)" error={fieldError(state, "reason")} />
              <SubmitButton pendingLabel="Saving version…">Save as v{version + 1}</SubmitButton>
            </div>
          )}
        </ActionForm>
      )}
    </Dialog>
  );
}

export function AcceptDialog({ id, options, signerName, signerEmail }: { id: string; options: { id: string; name: string; totalCents: number; depositCents: number; isRecommended: boolean }[]; signerName: string; signerEmail: string | null }) {
  const [optionId, setOptionId] = useState(options.find((o) => o.isRecommended)?.id ?? options[0]?.id ?? "");
  return (
    <Dialog
      title="Accept on behalf of customer"
      description="Use when the customer approves in person or by phone. Recorded as a typed signature by you, with time and IP."
      triggerVariant="success"
      trigger={
        <>
          <CheckCircle2 className="size-4" aria-hidden /> Accept
        </>
      }
    >
      <ActionForm action={acceptOnBehalf}>
        {(state) =>
          state.ok && state.data?.jobId ? (
            <div className="space-y-3">
              <Alert tone="success" title="Estimate accepted">
                A job was created{state.data.depositInvoiceId ? " and a deposit invoice raised" : ""}.
              </Alert>
              <div className="flex flex-wrap gap-2">
                <Link href={`/admin/jobs/${String(state.data.jobId)}`} className="inline-flex h-9 items-center rounded-lg bg-brand px-4 text-sm font-semibold text-brand-ink">
                  Open job
                </Link>
                {state.data.depositInvoiceId ? (
                  <Link href={`/admin/invoices/${String(state.data.depositInvoiceId)}`} className="inline-flex h-9 items-center rounded-lg border border-border-strong px-4 text-sm font-semibold">
                    Deposit invoice
                  </Link>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <input type="hidden" name="id" value={id} />
              <fieldset>
                <legend className="mb-2 text-sm font-medium">Option approved</legend>
                <div className="space-y-2">
                  {options.map((o) => (
                    <label key={o.id} className={cn("flex cursor-pointer items-center justify-between gap-3 rounded-lg border p-3 text-sm", optionId === o.id ? "border-brand bg-brand/5" : "border-border")}>
                      <span className="flex items-center gap-2">
                        <input type="radio" name="optionId" value={o.id} checked={optionId === o.id} onChange={() => setOptionId(o.id)} className="accent-[var(--brand)]" />
                        <span className="font-medium">{o.name}</span>
                        {o.isRecommended ? <span className="text-xs text-muted">(recommended)</span> : null}
                      </span>
                      <span className="tabular text-right">
                        {formatCents(o.totalCents)}
                        {o.depositCents ? <span className="block text-xs text-muted">deposit {formatCents(o.depositCents)}</span> : null}
                      </span>
                    </label>
                  ))}
                </div>
                {fieldError(state, "optionId") ? <p className="mt-1 text-xs text-danger">{fieldError(state, "optionId")}</p> : null}
              </fieldset>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input label="Customer name (signer)" name="signerName" required defaultValue={signerName} error={fieldError(state, "signerName")} />
                <Input label="Customer email" name="signerEmail" type="email" defaultValue={signerEmail ?? ""} error={fieldError(state, "signerEmail")} />
              </div>
              <Checkbox name="confirm" label="The customer approved this option and the estimate terms." />
              {fieldError(state, "confirm") ? <p className="-mt-2 text-xs text-danger">{fieldError(state, "confirm")}</p> : null}
              <SubmitButton variant="success" pendingLabel="Accepting…">
                Accept & create job
              </SubmitButton>
            </div>
          )
        }
      </ActionForm>
    </Dialog>
  );
}

export function DeclineDialog({ id }: { id: string }) {
  return (
    <Dialog
      title="Mark as declined"
      description="Moves any linked lead to follow-up and stops the estimate follow-up automation."
      triggerVariant="ghost"
      trigger={
        <>
          <ThumbsDown className="size-4" aria-hidden /> Decline
        </>
      }
    >
      {(close) => (
        <ActionForm action={declineEstimateAction} onSuccess={close}>
          {(state) => (
            <div className="space-y-4">
              <input type="hidden" name="id" value={id} />
              <Textarea label="Reason" name="reason" required placeholder="e.g. Went with a competitor on price, postponed until spring" error={fieldError(state, "reason")} />
              <ConfirmSubmitButton message="Mark this estimate as declined?" pendingLabel="Saving…">
                Mark declined
              </ConfirmSubmitButton>
            </div>
          )}
        </ActionForm>
      )}
    </Dialog>
  );
}
