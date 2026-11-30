"use client";

import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Input, Select, Textarea } from "@/components/ui/field";
import { approveCampaignAction, recordReferral, scheduleCampaignAction, sendTestAction, updateReferralAction } from "./actions";

export function TestSendForm({ id, channel, defaultTo }: { id: string; channel: "email" | "sms"; defaultTo?: string }) {
  return (
    <ActionForm action={sendTestAction}>
      {(state) => (
        <div className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="id" value={id} />
          <Input label={channel === "email" ? "Send a TEST to email" : "Send a TEST to mobile"} name="to" type={channel === "email" ? "email" : "tel"} defaultValue={defaultTo ?? ""} required error={fieldError(state, "to")} wrapperClassName="min-w-[240px] flex-1" />
          <SubmitButton variant="outline" pendingLabel="Sending…">
            Send test
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function ApproveForm({ id, requireNote, guidance, selfApproval }: { id: string; requireNote: boolean; guidance: string; selfApproval: boolean }) {
  return (
    <ActionForm action={approveCampaignAction}>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="id" value={id} />
          {guidance ? <p className="text-xs text-muted">{guidance}</p> : null}
          {selfApproval ? <p className="rounded-md bg-warning-bg px-2 py-1.5 text-xs text-warning">You created this campaign. A second person should review it; if you approve it yourself, that is recorded in the audit log.</p> : null}
          <Textarea label={requireNote ? "Approval note (required)" : "Approval note (optional)"} name="note" rows={2} error={fieldError(state, "note")} />
          <SubmitButton variant="success" pendingLabel="Approving…">
            Approve campaign
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function ScheduleForm({ id, defaultValue }: { id: string; defaultValue: string }) {
  return (
    <ActionForm action={scheduleCampaignAction}>
      {(state) => (
        <div className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="id" value={id} />
          <Input label="Send at (business time)" name="scheduledAt" type="datetime-local" defaultValue={defaultValue} required error={fieldError(state, "scheduledAt")} />
          <SubmitButton variant="outline">Schedule</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function RecordReferralForm({ customers }: { customers: { id: string; name: string }[] }) {
  const opts = customers.map((c) => ({ value: c.id, label: c.name }));
  return (
    <ActionForm action={recordReferral} resetOnSuccess successMessage="Recorded.">
      {(state) => (
        <div className="space-y-3">
          <Select label="Referred by" name="referrerCustomerId" placeholder="Choose customer" options={opts} error={fieldError(state, "referrerCustomerId")} />
          <Select label="New customer (if already a customer)" name="referredCustomerId" placeholder="—" options={opts} error={fieldError(state, "referredCustomerId")} />
          <Input label="Referral code" name="code" hint="Defaults to the referrer's code" />
          <SubmitButton>Record referral</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function RewardForm({ id }: { id: string }) {
  return (
    <ActionForm action={updateReferralAction}>
      {(state) => (
        <div className="flex items-end gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="status" value="rewarded" />
          <Input label="Reward ($)" name="reward" inputMode="decimal" error={fieldError(state, "rewardCents") ?? fieldError(state, "reward")} wrapperClassName="w-28" />
          <SubmitButton size="sm" variant="outline">
            Mark rewarded
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}
