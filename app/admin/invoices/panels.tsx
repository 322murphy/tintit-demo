"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Input, Select, Textarea, Checkbox } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { createFinalInvoiceAction, creditNoteAction, issueDraftAction, payLinkAction, recordPaymentAction, refundAction, sendInvoiceAction, voidInvoiceAction } from "./actions";

const dollars = (cents: number) => (cents / 100).toFixed(2);

export function CreateFinalButton({ jobId }: { jobId: string }) {
  return (
    <ActionForm action={createFinalInvoiceAction} redirectTo={(s) => (s.data?.id ? `/admin/invoices/${String(s.data.id)}` : undefined)} className="shrink-0">
      <input type="hidden" name="jobId" value={jobId} />
      <SubmitButton size="xs" pendingLabel="Creating…">
        Create final invoice
      </SubmitButton>
    </ActionForm>
  );
}

export function RecordPaymentForm({ invoiceId, balanceCents, idempotencyKey, onDone }: { invoiceId: string; balanceCents: number; idempotencyKey: string; onDone?: () => void }) {
  const [method, setMethod] = useState("terminal");
  return (
    <ActionForm action={recordPaymentAction} onSuccess={() => onDone?.()}>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="invoiceId" value={invoiceId} />
          <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Method"
              name="method"
              value={method}
              onChange={(e) => setMethod(e.target.value)}
              options={[
                { value: "terminal", label: "Card — external terminal" },
                { value: "cash", label: "Cash" },
                { value: "check", label: "Check" },
                { value: "ach", label: "ACH / bank transfer" },
                { value: "other", label: "Other" },
              ]}
            />
            <Input label="Amount" name="amount" inputMode="decimal" defaultValue={dollars(balanceCents)} required error={fieldError(state, "amount")} hint="Defaults to the balance due" />
          </div>
          <Input label={method === "check" ? "Check number" : "Reference"} name="reference" required={method === "check"} placeholder={method === "terminal" ? "Terminal receipt / auth code" : method === "ach" ? "Bank reference" : ""} error={fieldError(state, "reference")} />
          <Textarea label="Notes" name="notes" rows={2} />
          <p className="text-xs text-muted">Recorded as a manual payment. Card-terminal payments are processed on your terminal — this only records them.</p>
          <SubmitButton pendingLabel="Recording…">Record payment</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

function CopyField({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-3 flex items-center gap-2">
      <input readOnly value={value} className="h-9 w-full min-w-0 rounded-lg border border-border-strong bg-surface-2 px-2 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} aria-label="Pay link" />
      <Button
        size="sm"
        variant="outline"
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}

export function PayLinkForm({ invoiceId }: { invoiceId: string }) {
  return (
    <ActionForm action={payLinkAction} refresh={false}>
      {(state) => (
        <div>
          <input type="hidden" name="invoiceId" value={invoiceId} />
          <p className="text-sm text-muted">Generates a secure, expiring link where the customer can view and pay this invoice online.</p>
          <SubmitButton size="sm" variant="outline" className="mt-3" pendingLabel="Generating…">
            Generate pay link
          </SubmitButton>
          {state.ok && state.data?.link ? <CopyField value={String(state.data.link)} /> : null}
        </div>
      )}
    </ActionForm>
  );
}

export function SendInvoiceForm({ invoiceId, hasEmail, hasPhone }: { invoiceId: string; hasEmail: boolean; hasPhone: boolean }) {
  return (
    <ActionForm action={sendInvoiceAction}>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="invoiceId" value={invoiceId} />
          <Checkbox name="email" label="Email" hint={hasEmail ? "Branded email with the pay link" : "No email on file"} defaultChecked={hasEmail} disabled={!hasEmail} />
          <Checkbox name="sms" label="Text message" hint={hasPhone ? "Short text with the pay link" : "No phone on file"} disabled={!hasPhone} />
          <Textarea name="message" label="Personal note (optional)" rows={2} />
          <p className="text-xs text-muted">Delivery status is shown exactly as reported by the email/SMS provider. If a provider isn’t configured the message is logged, not sent.</p>
          <SubmitButton pendingLabel="Sending…">Send invoice</SubmitButton>
          {!state.ok && state.data?.link ? (
            <div>
              <p className="mt-2 text-xs text-muted">You can share the pay link manually instead:</p>
              <CopyField value={String(state.data.link)} />
            </div>
          ) : null}
        </div>
      )}
    </ActionForm>
  );
}

export function RefundForm({ invoiceId, paymentId, refundableCents, isStripe, stripeConfigured }: { invoiceId: string; paymentId: string; refundableCents: number; isStripe: boolean; stripeConfigured: boolean }) {
  return (
    <ActionForm action={refundAction}>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="invoiceId" value={invoiceId} />
          <input type="hidden" name="paymentId" value={paymentId} />
          <Input label="Refund amount" name="amount" inputMode="decimal" defaultValue={dollars(refundableCents)} hint={`Up to ${dollars(refundableCents)}`} error={fieldError(state, "amount")} required />
          <Textarea label="Reason" name="reason" rows={2} required error={fieldError(state, "reason")} />
          {isStripe ? (
            stripeConfigured ? (
              <p className="text-xs text-muted">This card payment will be refunded through Stripe. The invoice updates when Stripe confirms.</p>
            ) : (
              <p className="rounded-lg bg-warning-bg px-3 py-2 text-xs text-warning">Stripe is not configured in this environment, so this refund can’t be sent to the card. Refund in the Stripe dashboard first.</p>
            )
          ) : (
            <p className="text-xs text-muted">Manual payment: this records the refund. Return the money to the customer yourself (cash, check or your card terminal).</p>
          )}
          <SubmitButton variant="danger" pendingLabel="Refunding…" disabled={isStripe && !stripeConfigured}>
            Refund
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function CreditNoteForm({ invoiceId, balanceCents }: { invoiceId: string; balanceCents: number }) {
  return (
    <ActionForm action={creditNoteAction}>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="invoiceId" value={invoiceId} />
          <Input label="Credit amount" name="amount" inputMode="decimal" hint={`Up to the balance of ${dollars(balanceCents)}`} error={fieldError(state, "amount")} required />
          <Textarea label="Reason" name="reason" rows={2} placeholder="e.g. Goodwill adjustment, pricing correction" required error={fieldError(state, "reason")} />
          <SubmitButton pendingLabel="Issuing…">Issue credit note</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function VoidForm({ invoiceId, number }: { invoiceId: string; number: string }) {
  const router = useRouter();
  return (
    <ActionForm action={voidInvoiceAction} onSuccess={() => router.refresh()}>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="invoiceId" value={invoiceId} />
          <p className="text-sm text-muted">Voiding {number} keeps it on record for audit but removes it from receivables. This cannot be undone.</p>
          <Textarea label="Reason" name="reason" rows={2} required error={fieldError(state, "reason")} />
          <SubmitButton variant="danger" pendingLabel="Voiding…">
            Void invoice
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function IssueDraftForm({ invoiceId }: { invoiceId: string }) {
  return (
    <ActionForm action={issueDraftAction}>
      {(state) => (
        <div className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="invoiceId" value={invoiceId} />
          <Input label="Due in (days)" name="dueInDays" type="number" min={0} max={365} defaultValue={0} wrapperClassName="w-32" error={fieldError(state, "dueInDays")} />
          <SubmitButton size="md" pendingLabel="Issuing…">
            Issue invoice
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}
