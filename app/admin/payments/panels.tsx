"use client";

import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { ConfirmSubmit } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/field";
import { recordChargebackAction, resolveChargebackAction } from "./actions";

export function ChargebackForm({ paymentId, amountCents }: { paymentId: string; amountCents: number }) {
  return (
    <ActionForm action={recordChargebackAction}>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="paymentId" value={paymentId} />
          <Input label="Disputed amount" name="amount" inputMode="decimal" defaultValue={(amountCents / 100).toFixed(2)} required error={fieldError(state, "amount")} />
          <Input label="Processor case / dispute ID" name="providerRef" placeholder="Optional" />
          <Textarea label="Reason given" name="reason" rows={2} required placeholder="e.g. Product not received, fraudulent" error={fieldError(state, "reason")} />
          <SubmitButton variant="danger" pendingLabel="Saving…">
            Record chargeback
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function ResolveChargeback({ chargebackId }: { chargebackId: string }) {
  return (
    <div className="flex flex-wrap justify-end gap-1.5">
      <ActionForm action={resolveChargebackAction}>
        <input type="hidden" name="chargebackId" value={chargebackId} />
        <input type="hidden" name="outcome" value="won" />
        <SubmitButton size="xs" variant="success">
          Mark won
        </SubmitButton>
      </ActionForm>
      <ActionForm action={resolveChargebackAction}>
        <input type="hidden" name="chargebackId" value={chargebackId} />
        <input type="hidden" name="outcome" value="lost" />
        <ConfirmSubmit size="xs" message="Mark this chargeback lost? The amount is recorded as a refund and the invoice balance reopens.">
          Mark lost
        </ConfirmSubmit>
      </ActionForm>
    </div>
  );
}
