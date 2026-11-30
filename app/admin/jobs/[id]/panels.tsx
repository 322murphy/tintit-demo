"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, ClipboardCheck, Pause, Play, ShieldAlert, Trash2, X } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/field";
import { Dialog, ConfirmSubmit } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/primitives";
import { buttonClass } from "@/components/ui/button";
import { SignatureField } from "@/components/ops/signature-field";
import { ElapsedClock } from "@/components/ops/misc";
import { cn, initials } from "@/lib/utils";
import {
  addChangeOrderAction,
  addCrewAction,
  addManualTimeAction,
  checkInAction,
  completeQcAction,
  decideChangeOrderAction,
  overrideJobStatusAction,
  overrideQcAction,
  recordUsageAction,
  releaseReservationAction,
  removeCrewAction,
  reserveMaterialAction,
  saveJobDetailsAction,
  setPhotoVisibilityAction,
  startQcAction,
  startTimerAction,
  stopTimerAction,
  toggleJobItemAction,
  transitionJobAction,
} from "../actions";

type Opt = { value: string; label: string };

const VERB: Record<string, string> = {
  awaiting_deposit: "Awaiting deposit",
  scheduled: "Mark scheduled",
  pending: "Back to pending",
  inspection_complete: "Inspection complete",
  ready_for_production: "Ready for production",
  tint_removal: "Start tint removal",
  preparation: "Start prep",
  installation: "Start installation",
  quality_inspection: "Request QC",
  correction_required: "Needs correction",
  completed: "Complete job",
  ready_for_pickup: "Ready for pickup",
  delivered: "Mark delivered",
  closed: "Close job",
};

export function JobActionBar({ jobId, status, statusLabel, next, canOverride, allStatuses }: { jobId: string; status: string; statusLabel: string; next: Opt[]; canOverride: boolean; allStatuses: Opt[] }) {
  const forward = next.filter((n) => n.value !== "cancelled" && n.value !== "checked_in");
  const canCheckIn = next.some((n) => n.value === "checked_in");
  const canCancel = next.some((n) => n.value === "cancelled");
  return (
    <div className="mb-4 rounded-xl border border-border bg-surface p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-xs font-medium uppercase tracking-wide text-muted">Next step</span>
        {canCheckIn ? (
          <Link href={`/admin/jobs/${jobId}?tab=checkin`} className={buttonClass("primary", "sm")}>
            <ClipboardCheck className="size-4" aria-hidden /> Check in
          </Link>
        ) : null}
        {forward.length ? (
          <ActionForm action={transitionJobAction} className="contents" showStatus={false}>
            {(state) => (
              <>
                <input type="hidden" name="jobId" value={jobId} />
                {forward.map((n, i) => (
                  <SubmitButton key={n.value} name="to" value={n.value} size="sm" variant={i === 0 && !canCheckIn ? "primary" : "outline"}>
                    {VERB[n.value] ?? n.label}
                  </SubmitButton>
                ))}
                {state.at && !state.ok && state.error ? (
                  <p role="alert" className="flex w-full items-start gap-2 rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">
                    <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span>
                      {state.error}
                      {canOverride ? " Use Override… if a manager approves skipping this step." : " Ask a manager if this step needs to be skipped."}
                    </span>
                  </p>
                ) : null}
                {state.at && state.ok ? (
                  <p role="status" className="w-full rounded-lg bg-success-bg px-3 py-2 text-sm text-success">
                    {state.message}
                  </p>
                ) : null}
              </>
            )}
          </ActionForm>
        ) : null}
        {!forward.length && !canCheckIn ? <span className="text-sm text-muted">No further steps — {statusLabel.toLowerCase()}.</span> : null}
        <div className="ml-auto flex flex-wrap gap-2">
          {canCancel ? (
            <ActionForm action={transitionJobAction} showStatus={false}>
              <input type="hidden" name="jobId" value={jobId} />
              <input type="hidden" name="to" value="cancelled" />
              <ConfirmSubmit message="Cancel this job? Material reservations are released." variant="ghost" className="text-danger">
                Cancel job
              </ConfirmSubmit>
            </ActionForm>
          ) : null}
          {canOverride && status !== "closed" ? (
            <Dialog trigger="Override…" title="Override job status" description="Skip workflow steps or failed gates. Requires a reason; recorded in the audit log and the job history.">
              {(close) => (
                <ActionForm action={overrideJobStatusAction} onSuccess={close}>
                  {(state) => (
                    <div className="space-y-3">
                      <input type="hidden" name="jobId" value={jobId} />
                      <Select name="to" label="Move to" options={allStatuses} defaultValue={next[0]?.value ?? allStatuses[0]?.value} error={fieldError(state, "to")} />
                      <Textarea name="reason" label="Reason" required rows={3} placeholder="e.g. Customer signed paper authorization; QC done verbally by manager" error={fieldError(state, "reason")} />
                      <SubmitButton variant="danger" pendingLabel="Applying…">
                        Apply override
                      </SubmitButton>
                    </div>
                  )}
                </ActionForm>
              )}
            </Dialog>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function JobDetailsForm({ job, bays }: { job: { id: string; instructions: string | null; customerNotes: string | null; internalNotes: string | null; priority: string; bayId: string | null; poNumber: string | null }; bays: { id: string; name: string }[] }) {
  return (
    <ActionForm action={saveJobDetailsAction} successMessage="Saved.">
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-3">
          <input type="hidden" name="jobId" value={job.id} />
          <Textarea wrapperClassName="sm:col-span-3" name="instructions" label="Installer instructions" defaultValue={job.instructions ?? ""} rows={3} error={fieldError(state, "instructions")} />
          <Textarea wrapperClassName="sm:col-span-3" name="customerNotes" label="Customer-facing notes" hint="May appear on the customer's job summary." defaultValue={job.customerNotes ?? ""} rows={2} />
          <Textarea wrapperClassName="sm:col-span-3" name="internalNotes" label="Internal notes" hint="Staff only." defaultValue={job.internalNotes ?? ""} rows={2} />
          <Select name="priority" label="Priority" defaultValue={job.priority} options={[{ value: "normal", label: "Normal" }, { value: "rush", label: "Rush" }]} />
          <Select name="bayId" label="Bay" defaultValue={job.bayId ?? ""} placeholder="No bay" options={bays.map((b) => ({ value: b.id, label: b.name }))} error={fieldError(state, "bayId")} />
          <Input name="poNumber" label="Customer PO #" defaultValue={job.poNumber ?? ""} />
          <div className="sm:col-span-3">
            <SubmitButton size="sm" pendingLabel="Saving…">
              Save details
            </SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}

export function CrewManager({ jobId, crew, techs, canEdit }: { jobId: string; crew: { userId: string; name: string; role: string }[]; techs: { id: string; name: string }[]; canEdit: boolean }) {
  const available = techs.filter((t) => !crew.some((c) => c.userId === t.id));
  return (
    <div className="space-y-4">
      {crew.length === 0 ? <p className="text-sm text-muted">Nobody assigned yet.</p> : null}
      <ul className="space-y-2">
        {crew.map((c) => (
          <li key={c.userId} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm">
              <span className="flex size-7 items-center justify-center rounded-full bg-surface-3 text-xs font-bold">{initials(c.name)}</span>
              {c.name}
              <Badge tone={c.role === "lead" ? "brand" : "neutral"}>{c.role}</Badge>
            </span>
            {canEdit ? (
              <ActionForm action={removeCrewAction} showStatus={false}>
                <input type="hidden" name="jobId" value={jobId} />
                <input type="hidden" name="userId" value={c.userId} />
                <button type="submit" className="rounded p-1 text-muted hover:bg-surface-2 hover:text-danger" aria-label={`Remove ${c.name}`}>
                  <Trash2 className="size-4" />
                </button>
              </ActionForm>
            ) : null}
          </li>
        ))}
      </ul>
      {canEdit ? (
        <ActionForm action={addCrewAction} resetOnSuccess>
          {(state) => (
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <input type="hidden" name="jobId" value={jobId} />
              <Select name="userId" aria-label="Installer" placeholder={available.length ? "Add installer…" : "All installers assigned"} options={available.map((t) => ({ value: t.id, label: t.name }))} error={fieldError(state, "userId")} />
              <Select name="role" aria-label="Role" defaultValue={crew.some((c) => c.role === "lead") ? "installer" : "lead"} options={[{ value: "lead", label: "Lead" }, { value: "installer", label: "Installer" }]} />
              <SubmitButton size="sm" variant="outline" className="col-span-2">
                Add to crew
              </SubmitButton>
            </div>
          )}
        </ActionForm>
      ) : null}
    </div>
  );
}

export function ItemToggle({ itemId, complete, large }: { itemId: string; complete: boolean; large?: boolean }) {
  return (
    <ActionForm action={toggleJobItemAction} showStatus={false}>
      <input type="hidden" name="itemId" value={itemId} />
      <input type="hidden" name="complete" value={complete ? "false" : "true"} />
      <button
        type="submit"
        aria-pressed={complete}
        aria-label={complete ? "Mark incomplete" : "Mark complete"}
        className={cn("inline-flex items-center justify-center rounded-lg border font-semibold transition-colors", large ? "h-12 min-w-28 gap-2 px-4 text-base" : "h-8 gap-1 px-2.5 text-xs", complete ? "border-success bg-success-bg text-success" : "border-border-strong bg-surface text-muted hover:text-fg")}
      >
        <Check className={large ? "size-5" : "size-3.5"} aria-hidden /> {complete ? "Done" : "Mark done"}
      </button>
    </ActionForm>
  );
}

export function CheckInForm({
  jobId,
  filmLabel,
  vlt,
  isVehicle,
  defaults,
  techs,
  bays,
}: {
  jobId: string;
  filmLabel: string;
  vlt: number | null;
  isVehicle: boolean;
  defaults: { vin: string; plate: string; existingTint: string; technicianId: string; bayId: string; estimatedCompletion: string; signatureName: string };
  techs: { id: string; name: string }[];
  bays: { id: string; name: string }[];
}) {
  return (
    <ActionForm action={checkInAction}>
      {(state) => (
        <div className="space-y-6">
          <input type="hidden" name="jobId" value={jobId} />
          {isVehicle ? (
            <div className="grid gap-4 sm:grid-cols-3">
              <Input name="vin" label="VIN" maxLength={17} defaultValue={defaults.vin} className="font-mono uppercase" error={fieldError(state, "vin")} />
              <Input name="plate" label="Plate" defaultValue={defaults.plate} className="uppercase" error={fieldError(state, "plate")} />
              <Input name="odometer" label="Odometer" inputMode="numeric" error={fieldError(state, "odometer")} />
            </div>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Textarea name="existingDamage" label="Existing damage" rows={2} placeholder="Chips, scratches, cracked glass, damaged trim…" />
            <Textarea name="existingTint" label="Existing tint" rows={2} defaultValue={defaults.existingTint} placeholder="None / old film on back glass…" />
            <Input name="glassCondition" label="Glass condition" placeholder="Good, scratched, rock chip on windshield…" />
            <Input name="belongings" label="Customer belongings left inside" placeholder="Phone mount, child seat…" />
          </div>
          <fieldset className="rounded-xl border-2 border-brand/50 bg-brand/10 p-4">
            <legend className="px-1 text-sm font-semibold">Confirm with the customer</legend>
            <p className="mb-3 text-lg font-bold">{filmLabel}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Checkbox name="filmConfirmed" label="Film product confirmed" hint={filmLabel} />
                {fieldError(state, "filmConfirmed") ? <p className="mt-1 text-xs font-medium text-danger">{fieldError(state, "filmConfirmed")}</p> : null}
              </div>
              <div>
                <Checkbox name="shadeConfirmed" label="Shade confirmed" hint={vlt ? `${vlt}% VLT` : "Shade per estimate"} />
                {fieldError(state, "shadeConfirmed") ? <p className="mt-1 text-xs font-medium text-danger">{fieldError(state, "shadeConfirmed")}</p> : null}
              </div>
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-3">
            <Input name="estimatedCompletion" type="time" label="Estimated completion" defaultValue={defaults.estimatedCompletion} />
            <Select name="technicianId" label="Lead technician" defaultValue={defaults.technicianId} placeholder="—" options={techs.map((t) => ({ value: t.id, label: t.name }))} error={fieldError(state, "technicianId")} />
            <Select name="bayId" label="Bay" defaultValue={defaults.bayId} placeholder="—" options={bays.map((b) => ({ value: b.id, label: b.name }))} error={fieldError(state, "bayId")} />
          </div>
          <Textarea name="notes" label="Check-in notes" rows={2} />
          <div className="max-w-xl">
            <SignatureField defaultName={defaults.signatureName} error={fieldError(state, "signatureData") ?? fieldError(state, "signatureName")} />
          </div>
          <SubmitButton size="lg" pendingLabel="Recording check-in…">
            <ClipboardCheck className="size-5" aria-hidden /> Complete check-in
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function VisibilityToggle({ fileId, visibility }: { fileId: string; visibility: string }) {
  const toCustomer = visibility !== "customer";
  return (
    <ActionForm action={setPhotoVisibilityAction} showStatus={false}>
      <input type="hidden" name="fileId" value={fileId} />
      <input type="hidden" name="visibility" value={toCustomer ? "customer" : "internal"} />
      <button type="submit" title={toCustomer ? "Share with customer" : "Make internal"} className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", toCustomer ? "bg-surface-3 text-muted hover:text-fg" : "bg-success-bg text-success")}>
        {toCustomer ? "Internal" : "Customer"}
      </button>
    </ActionForm>
  );
}

export function UsageForm({ jobId, rolls, otherRolls, items, filmLabel, large }: { jobId: string; rolls: { id: string; label: string; remaining: number }[]; otherRolls: { id: string; label: string; remaining: number }[]; items: { id: string; label: string }[]; filmLabel: string | null; large?: boolean }) {
  const [mode, setMode] = useState<"roll" | "item">(rolls.length || otherRolls.length ? "roll" : "item");
  const [showAll, setShowAll] = useState(rolls.length === 0);
  const list = showAll ? [...rolls, ...otherRolls] : rolls;
  return (
    <ActionForm action={recordUsageAction} resetOnSuccess>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="jobId" value={jobId} />
          <div className="flex gap-1 rounded-lg bg-surface-2 p-1" role="group" aria-label="Material type">
            <button type="button" onClick={() => setMode("roll")} aria-pressed={mode === "roll"} className={cn("flex-1 rounded-md px-3 py-1.5 text-sm font-medium", mode === "roll" ? "bg-surface shadow-sm" : "text-muted")}>
              Film roll
            </button>
            <button type="button" onClick={() => setMode("item")} aria-pressed={mode === "item"} className={cn("flex-1 rounded-md px-3 py-1.5 text-sm font-medium", mode === "item" ? "bg-surface shadow-sm" : "text-muted")}>
              Consumable / other
            </button>
          </div>
          {mode === "roll" ? (
            <>
              <Select name="rollId" label={filmLabel && !showAll ? `Roll (${filmLabel})` : "Roll"} placeholder={list.length ? "Choose a roll…" : "No rolls in stock at this location"} options={list.map((r) => ({ value: r.id, label: `${r.label} · ${r.remaining.toFixed(1)} ft left` }))} error={fieldError(state, "rollId")} className={large ? "h-12 text-base" : undefined} />
              {otherRolls.length && !showAll ? (
                <button type="button" onClick={() => setShowAll(true)} className="text-xs font-medium text-muted underline hover:text-fg">
                  Show rolls of other films ({otherRolls.length})
                </button>
              ) : null}
            </>
          ) : (
            <Select name="itemId" label="Item" placeholder="Choose an item…" options={items.map((i) => ({ value: i.id, label: i.label }))} error={fieldError(state, "itemId")} className={large ? "h-12 text-base" : undefined} />
          )}
          <div className="grid grid-cols-2 gap-3">
            <Input name="quantity" type="number" step="0.1" min="0" inputMode="decimal" label={mode === "roll" ? "Used (ft)" : "Quantity used"} required error={fieldError(state, "quantity")} className={large ? "h-12 text-base" : undefined} />
            <Input name="waste" type="number" step="0.1" min="0" inputMode="decimal" label={mode === "roll" ? "Waste (ft)" : "Waste"} defaultValue="0" error={fieldError(state, "waste")} className={large ? "h-12 text-base" : undefined} />
          </div>
          <SubmitButton size={large ? "xl" : "md"} className={large ? "w-full" : undefined} pendingLabel="Recording…">
            Record usage
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function ReserveForm({ jobId, items, rolls, defaultFilmProductId }: { jobId: string; items: { id: string; label: string; filmProductId: string | null }[]; rolls: { id: string; itemId: string; label: string }[]; defaultFilmProductId: string | null }) {
  const [itemId, setItemId] = useState(items.find((i) => defaultFilmProductId && i.filmProductId === defaultFilmProductId)?.id ?? "");
  const itemRolls = rolls.filter((r) => r.itemId === itemId);
  return (
    <ActionForm action={reserveMaterialAction} resetOnSuccess>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="jobId" value={jobId} />
          <Select name="itemId" label="Item" value={itemId} onChange={(e) => setItemId(e.target.value)} placeholder="Choose an item…" options={items.map((i) => ({ value: i.id, label: i.label }))} error={fieldError(state, "itemId")} />
          <Select name="rollId" label="Specific roll (optional)" placeholder={itemRolls.length ? "Any roll" : "No rolls for this item here"} options={itemRolls.map((r) => ({ value: r.id, label: r.label }))} error={fieldError(state, "rollId")} />
          <Input name="quantity" type="number" step="0.1" min="0" label="Quantity" required error={fieldError(state, "quantity")} />
          <SubmitButton variant="outline" pendingLabel="Reserving…">
            Reserve
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function ReleaseReservation({ reservationId }: { reservationId: string }) {
  return (
    <ActionForm action={releaseReservationAction} showStatus={false}>
      <input type="hidden" name="reservationId" value={reservationId} />
      <SubmitButton size="xs" variant="ghost">
        Release
      </SubmitButton>
    </ActionForm>
  );
}

export function TimerControls({ jobId, runningSince, otherJobRunning, baseMinutes, large }: { jobId: string; runningSince: string | null; otherJobRunning: boolean; baseMinutes: number; large?: boolean }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-4", large && "justify-between")}>
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-muted">{runningSince ? "Running" : "My time on this job"}</p>
        <ElapsedClock runningSince={runningSince} baseMinutes={baseMinutes} className={cn("font-mono font-bold", large ? "text-5xl" : "text-3xl", runningSince && "text-success")} />
        {otherJobRunning && !runningSince ? <p className="mt-1 text-xs text-warning">Your timer is running on another job — starting here will stop it.</p> : null}
      </div>
      {runningSince ? (
        <ActionForm action={stopTimerAction}>
          <input type="hidden" name="jobId" value={jobId} />
          <SubmitButton variant="secondary" size={large ? "xl" : "md"} className={large ? "min-w-40" : undefined} pendingLabel="Stopping…">
            <Pause className="size-5" aria-hidden /> Pause
          </SubmitButton>
        </ActionForm>
      ) : (
        <ActionForm action={startTimerAction}>
          <input type="hidden" name="jobId" value={jobId} />
          <SubmitButton variant="success" size={large ? "xl" : "md"} className={large ? "min-w-40" : undefined} pendingLabel="Starting…">
            <Play className="size-5" aria-hidden /> {baseMinutes > 0 ? "Resume" : "Start"}
          </SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}

export function ManualTimeForm({ jobId, staff, defaultDate }: { jobId: string; staff: { id: string; name: string }[]; defaultDate: string }) {
  return (
    <ActionForm action={addManualTimeAction} resetOnSuccess>
      {(state) => (
        <div className="grid gap-3 sm:grid-cols-4">
          <input type="hidden" name="jobId" value={jobId} />
          <Select wrapperClassName="sm:col-span-4" name="userId" label="Team member" placeholder="Choose…" options={staff.map((s) => ({ value: s.id, label: s.name }))} error={fieldError(state, "userId")} />
          <Input name="date" type="date" label="Date" defaultValue={defaultDate} required error={fieldError(state, "date")} />
          <Input name="start" type="time" label="Start" required error={fieldError(state, "start")} />
          <Input name="end" type="time" label="End" required error={fieldError(state, "end")} />
          <Input name="note" label="Note" placeholder="Forgot to clock in" />
          <div className="sm:col-span-4">
            <SubmitButton size="sm" variant="outline" pendingLabel="Adding…">
              Add time entry
            </SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}

export function QcChecklist({ inspectionId, items, large }: { inspectionId: string; items: { id: string; label: string; required: boolean }[]; large?: boolean }) {
  return (
    <ActionForm action={completeQcAction}>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="inspectionId" value={inspectionId} />
          <ul className="divide-y divide-border rounded-xl border border-border">
            {items.map((it) => (
              <li key={it.id} className="space-y-2 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className={cn("font-medium", large ? "text-base" : "text-sm")}>
                    {it.label}
                    {it.required ? <span className="ml-1 text-danger" aria-hidden>*</span> : <span className="ml-1 text-xs text-muted">(optional)</span>}
                  </p>
                  <div className="flex gap-1" role="radiogroup" aria-label={it.label}>
                    {(
                      [
                        ["pass", "Pass", "peer-checked:bg-success peer-checked:text-white peer-checked:border-success"],
                        ["fail", "Fail", "peer-checked:bg-danger peer-checked:text-white peer-checked:border-danger"],
                        ["na", "N/A", "peer-checked:bg-surface-3 peer-checked:text-fg peer-checked:border-border-strong"],
                      ] as const
                    ).map(([v, label, checked]) =>
                      v === "na" && it.required ? null : (
                        <label key={v} className="relative">
                          <input type="radio" name={`r:${it.id}`} value={v} className="peer sr-only" />
                          <span className={cn("inline-flex cursor-pointer items-center justify-center rounded-lg border border-border-strong font-semibold text-muted peer-focus-visible:outline-2 peer-focus-visible:outline-ring", large ? "h-12 min-w-20 px-4 text-base" : "h-8 min-w-14 px-3 text-xs", checked)}>{label}</span>
                        </label>
                      ),
                    )}
                  </div>
                </div>
                <Input name={`n:${it.id}`} aria-label={`Note for ${it.label}`} placeholder="Note (required if failed)" error={fieldError(state, `n:${it.id}`)} className={large ? "h-11" : undefined} />
              </li>
            ))}
          </ul>
          <SubmitButton size={large ? "xl" : "md"} className={large ? "w-full" : undefined} pendingLabel="Saving results…">
            Submit inspection
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function StartQcButton({ jobId, large }: { jobId: string; large?: boolean }) {
  return (
    <ActionForm action={startQcAction}>
      <input type="hidden" name="jobId" value={jobId} />
      <SubmitButton size={large ? "xl" : "md"} className={large ? "w-full" : undefined} pendingLabel="Starting…">
        <ClipboardCheck className="size-5" aria-hidden /> Start quality inspection
      </SubmitButton>
    </ActionForm>
  );
}

export function OverrideQcForm({ inspectionId }: { inspectionId: string }) {
  return (
    <ActionForm action={overrideQcAction}>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="inspectionId" value={inspectionId} />
          <Textarea name="reason" label="Override reason" rows={2} required placeholder="Why is this passing without a full inspection?" error={fieldError(state, "reason")} />
          <SubmitButton size="sm" variant="danger" pendingLabel="Overriding…">
            Override QC
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function ChangeOrderForm({ jobId }: { jobId: string }) {
  return (
    <ActionForm action={addChangeOrderAction} resetOnSuccess>
      {(state) => (
        <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
          <input type="hidden" name="jobId" value={jobId} />
          <Input name="description" label="Description" required placeholder="Add sunroof; remove old film on back glass…" error={fieldError(state, "description")} />
          <Input name="amount" label="Amount ($)" required inputMode="decimal" placeholder="75.00" hint="Negative for a credit" error={fieldError(state, "amount")} />
          <div className="sm:col-span-2">
            <SubmitButton size="sm" pendingLabel="Adding…">
              Add change order
            </SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}

export function ChangeOrderDecision({ changeOrderId, defaultName }: { changeOrderId: string; defaultName: string }) {
  return (
    <ActionForm action={decideChangeOrderAction} className="w-full">
      {(state) => (
        <div className="flex flex-wrap items-end gap-2 rounded-lg bg-surface-2 p-3">
          <input type="hidden" name="changeOrderId" value={changeOrderId} />
          <Input wrapperClassName="min-w-48 flex-1" name="customerName" label="Customer approving" defaultValue={defaultName} required error={fieldError(state, "customerName")} />
          <SubmitButton name="decision" value="approve" size="sm" variant="success">
            <Check className="size-4" aria-hidden /> Approve
          </SubmitButton>
          <SubmitButton name="decision" value="decline" size="sm" variant="outline">
            <X className="size-4" aria-hidden /> Decline
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}
