"use client";

import { Check, PhoneCall, ThumbsDown, Trophy } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/field";
import { ConfirmSubmitButton } from "@/components/crm/confirm-submit";
import { addLeadTask, completeLeadTask, logLeadCall, moveLeadForm, updateLead } from "../actions";

type Staff = { id: string; name: string };

export type LeadEditValues = {
  id: string;
  title: string;
  serviceCategory: string | null;
  value: string;
  probability: number;
  expectedCloseOn: string | null;
  nextFollowUpAt: string;
  assignedTo: string | null;
  score: number;
  notes: string | null;
  lostReason: string | null;
  isLost: boolean;
};

export function LeadEditForm({ v, staff }: { v: LeadEditValues; staff: Staff[] }) {
  return (
    <ActionForm action={updateLead} successMessage="Lead saved.">
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="id" value={v.id} />
          <Input label="Title" name="title" required defaultValue={v.title} error={fieldError(state, "title")} wrapperClassName="sm:col-span-2" />
          <Select
            label="Service"
            name="serviceCategory"
            defaultValue={v.serviceCategory ?? ""}
            placeholder="—"
            options={[
              { value: "automotive", label: "Automotive" },
              { value: "residential", label: "Residential" },
              { value: "commercial", label: "Commercial" },
              { value: "fleet", label: "Fleet / dealership" },
              { value: "other", label: "Other" },
            ]}
          />
          <Select label="Assigned rep" name="assignedTo" defaultValue={v.assignedTo ?? ""} placeholder="Unassigned" options={staff.map((s) => ({ value: s.id, label: s.name }))} error={fieldError(state, "assignedTo")} />
          <Input label="Value ($)" name="value" inputMode="decimal" defaultValue={v.value} error={fieldError(state, "value")} />
          <Input label="Probability (%)" name="probability" type="number" min={0} max={100} defaultValue={v.probability} error={fieldError(state, "probability")} hint="Set automatically when the stage changes" />
          <Input label="Expected close" name="expectedCloseOn" type="date" defaultValue={v.expectedCloseOn ?? ""} error={fieldError(state, "expectedCloseOn")} />
          <Input label="Next follow-up" name="nextFollowUpAt" type="datetime-local" defaultValue={v.nextFollowUpAt} error={fieldError(state, "nextFollowUpAt")} />
          <Input label="Lead score (0–100)" name="score" type="number" min={0} max={100} defaultValue={v.score} error={fieldError(state, "score")} />
          {v.isLost ? <Input label="Lost reason" name="lostReason" required defaultValue={v.lostReason ?? ""} error={fieldError(state, "lostReason")} /> : null}
          <Textarea label="Notes" name="notes" defaultValue={v.notes ?? ""} wrapperClassName="sm:col-span-2" rows={4} />
          <div className="sm:col-span-2">
            <SubmitButton pendingLabel="Saving…">Save lead</SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}

export function LogCallDialog({ leadId }: { leadId: string }) {
  return (
    <Dialog
      title="Log call or attempt"
      description="Adds to the activity timeline and can advance the stage."
      triggerVariant="outline"
      trigger={
        <>
          <PhoneCall className="size-4" aria-hidden /> Log call
        </>
      }
    >
      {(close) => (
        <ActionForm action={logLeadCall} onSuccess={close}>
          {(state) => (
            <div className="space-y-4">
              <input type="hidden" name="leadId" value={leadId} />
              <Select
                label="Outcome"
                name="outcome"
                defaultValue="no_answer"
                options={[
                  { value: "no_answer", label: "Called — no answer" },
                  { value: "left_voicemail", label: "Called — left voicemail" },
                  { value: "connected", label: "Spoke with customer" },
                  { value: "email_sent", label: "Sent an email" },
                  { value: "note", label: "Note only" },
                ]}
              />
              <Textarea label="Details" name="body" placeholder="What was discussed, next steps…" />
              <Input label="Next follow-up" name="nextFollowUpAt" type="datetime-local" error={fieldError(state, "nextFollowUpAt")} />
              <Checkbox name="advance" label="Move the lead forward" hint="No answer → Contact attempted · Spoke → Contacted (never moves backwards)" defaultChecked />
              <SubmitButton pendingLabel="Saving…">Log it</SubmitButton>
            </div>
          )}
        </ActionForm>
      )}
    </Dialog>
  );
}

export function WonButton({ leadId }: { leadId: string }) {
  return (
    <ActionForm action={moveLeadForm} showStatus={false}>
      <input type="hidden" name="leadId" value={leadId} />
      <input type="hidden" name="stageKey" value="won" />
      <ConfirmSubmitButton variant="success" message="Mark this lead as won?">
        <Trophy className="size-4" aria-hidden /> Won
      </ConfirmSubmitButton>
    </ActionForm>
  );
}

export function LostDialog({ leadId }: { leadId: string }) {
  return (
    <Dialog
      title="Mark lead as lost"
      triggerVariant="ghost"
      trigger={
        <>
          <ThumbsDown className="size-4" aria-hidden /> Lost
        </>
      }
    >
      {(close) => (
        <ActionForm action={moveLeadForm} onSuccess={close}>
          {(state) => (
            <div className="space-y-4">
              <input type="hidden" name="leadId" value={leadId} />
              <input type="hidden" name="stageKey" value="lost" />
              <Select
                label="Reason"
                name="lostReason"
                required
                placeholder="Choose a reason"
                options={["Price", "Went with competitor", "No response", "Timing / postponed", "Outside service area", "Not a fit"].map((r) => ({ value: r, label: r }))}
                error={fieldError(state, "lostReason")}
              />
              <SubmitButton variant="danger" pendingLabel="Saving…">
                Mark lost
              </SubmitButton>
            </div>
          )}
        </ActionForm>
      )}
    </Dialog>
  );
}

export function StageSelect({ leadId, current, stages }: { leadId: string; current: string; stages: { key: string; name: string; kind: string }[] }) {
  return (
    <ActionForm action={moveLeadForm} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="leadId" value={leadId} />
      <Select label="Move to stage" name="stageKey" defaultValue={current} options={stages.filter((s) => s.kind !== "lost").map((s) => ({ value: s.key, label: s.name }))} wrapperClassName="min-w-[220px]" />
      <SubmitButton size="md" variant="outline">
        Move
      </SubmitButton>
    </ActionForm>
  );
}

export function TaskQuickAdd({ leadId, staff, defaultAssignee }: { leadId: string; staff: Staff[]; defaultAssignee: string | null }) {
  return (
    <ActionForm action={addLeadTask} resetOnSuccess>
      {(state) => (
        <div className="space-y-2">
          <input type="hidden" name="leadId" value={leadId} />
          <Input name="title" required placeholder="e.g. Send ceramic vs carbon comparison" aria-label="Task title" error={fieldError(state, "title")} />
          <div className="grid grid-cols-2 gap-2">
            <Input name="dueAt" type="datetime-local" aria-label="Due" error={fieldError(state, "dueAt")} />
            <Select
              name="priority"
              aria-label="Priority"
              defaultValue="normal"
              options={[
                { value: "low", label: "Low" },
                { value: "normal", label: "Normal" },
                { value: "high", label: "High" },
                { value: "urgent", label: "Urgent" },
              ]}
            />
          </div>
          <Select name="assignedTo" aria-label="Assignee" defaultValue={defaultAssignee ?? ""} placeholder="Lead owner" options={staff.map((s) => ({ value: s.id, label: s.name }))} />
          <SubmitButton size="sm" variant="outline" pendingLabel="Adding…">
            Add task
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function CompleteTaskButton({ taskId, leadId }: { taskId: string; leadId: string }) {
  return (
    <ActionForm action={completeLeadTask} showStatus={false}>
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="leadId" value={leadId} />
      <SubmitButton size="xs" variant="ghost">
        <Check className="size-3.5" aria-hidden />
        <span className="sr-only">Mark complete</span>
      </SubmitButton>
    </ActionForm>
  );
}
