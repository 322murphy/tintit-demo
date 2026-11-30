"use client";

import Link from "next/link";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/field";
import { ConfirmSubmit } from "@/components/ui/dialog";
import { buttonClass } from "@/components/ui/button";
import { registrationAction, replacementJobAction, updateClaimAction, voidWarrantyAction } from "./actions";

export function RegistrationForm({ warrantyId, status, reference, disabled }: { warrantyId: string; status: string; reference: string | null; disabled: boolean }) {
  return (
    <ActionForm action={registrationAction}>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="warrantyId" value={warrantyId} />
          <Select
            name="status"
            label="Manufacturer registration"
            defaultValue={status}
            disabled={disabled}
            options={[
              { value: "not_registered", label: "Not registered" },
              { value: "manual_pending", label: "Submitted manually — awaiting confirmation" },
              { value: "registered", label: "Registered (confirmed by manufacturer)" },
            ]}
          />
          <Input name="reference" label="Registration reference" defaultValue={reference ?? ""} disabled={disabled} error={fieldError(state, "reference")} placeholder="Manufacturer confirmation #" />
          {!disabled ? (
            <SubmitButton size="sm" variant="outline" pendingLabel="Saving…">
              Save registration
            </SubmitButton>
          ) : null}
        </div>
      )}
    </ActionForm>
  );
}

export function VoidWarrantyForm({ warrantyId }: { warrantyId: string }) {
  return (
    <ActionForm action={voidWarrantyAction}>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="warrantyId" value={warrantyId} />
          <Textarea name="reason" label="Reason" rows={2} required placeholder="Film removed by customer; installed by another shop…" error={fieldError(state, "reason")} />
          <ConfirmSubmit message="Void this warranty? The customer's certificate will show it as void.">Void warranty</ConfirmSubmit>
        </div>
      )}
    </ActionForm>
  );
}

const LABELS: Record<string, string> = {
  under_review: "Start review",
  inspection_scheduled: "Inspection scheduled",
  approved: "Approve claim",
  denied: "Deny claim",
  awaiting_manufacturer: "Awaiting manufacturer",
  replacement_scheduled: "Replacement scheduled",
  resolved: "Mark resolved",
};

export function ClaimTransitionForm({ claimId, next }: { claimId: string; next: string[] }) {
  if (!next.length) return <p className="text-sm text-muted">This claim is closed.</p>;
  return (
    <ActionForm action={updateClaimAction} resetOnSuccess>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="claimId" value={claimId} />
          <Textarea name="note" label="Note" rows={3} placeholder="What was found / decided? Required for approvals and denials." error={fieldError(state, "note")} />
          <Checkbox name="customerVisible" label="Visible to the customer" hint="Shown on the claim timeline in their portal." defaultChecked />
          <div className="flex flex-wrap gap-2">
            {next.map((s) => (
              <SubmitButton key={s} name="status" value={s} size="sm" variant={s === "approved" ? "success" : s === "denied" ? "danger" : "outline"}>
                {LABELS[s] ?? s}
              </SubmitButton>
            ))}
          </div>
        </div>
      )}
    </ActionForm>
  );
}

export function ReplacementJobButton({ claimId }: { claimId: string }) {
  return (
    <ActionForm action={replacementJobAction} redirectTo={(s) => (s.data?.jobId ? `/admin/jobs/${String(s.data.jobId)}` : undefined)}>
      <input type="hidden" name="claimId" value={claimId} />
      <SubmitButton size="sm" pendingLabel="Creating…">
        Create replacement job
      </SubmitButton>
    </ActionForm>
  );
}

export function ScheduleInspectionLink({ customerId }: { customerId: string }) {
  return (
    <Link href={`/admin/calendar/new?customerId=${customerId}&kind=warranty_inspection`} className={buttonClass("outline", "sm")}>
      Schedule inspection
    </Link>
  );
}
