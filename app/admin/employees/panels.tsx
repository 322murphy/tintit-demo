"use client";

import { useState } from "react";
import { Check, Copy, KeyRound, X } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { ConfirmSubmit } from "@/components/ui/dialog";
import { Input, Select, Textarea, Checkbox } from "@/components/ui/field";
import type { ActionState } from "@/lib/action";
import {
  addCertificationAction,
  approveCommissionsAction,
  calculateCommissionsAction,
  commissionRulesAction,
  createEmployeeAction,
  decideTimeOffAction,
  removeCertificationAction,
  requestTimeOffAction,
  resetPasswordAction,
  setHoursAction,
  updateAccessAction,
  updateProfileAction,
} from "./actions";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function TempPassword({ state }: { state: ActionState }) {
  const [copied, setCopied] = useState(false);
  const pw = state.ok ? (state.data?.tempPassword as string | undefined) : undefined;
  if (!pw) return null;
  return (
    <div className="mt-4 rounded-xl border border-brand/50 bg-brand/10 p-4" role="status">
      <p className="flex items-center gap-2 text-sm font-semibold text-fg">
        <KeyRound className="size-4" aria-hidden /> Temporary password — shown once
      </p>
      <p className="mt-1 text-xs text-muted">Share it securely (in person or by phone). It is stored only as a hash and can’t be displayed again. Ask them to change it from their profile after signing in.</p>
      <div className="mt-3 flex items-center gap-2">
        <code className="rounded-lg bg-surface px-3 py-2 font-mono text-base tracking-wider text-fg">{pw}</code>
        <button
          type="button"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 text-sm font-medium hover:bg-surface-2"
          onClick={async () => {
            await navigator.clipboard.writeText(pw);
            setCopied(true);
          }}
        >
          {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copied ? "Copied" : "Copy"}
        </button>
      </div>
      {state.data?.id ? (
        <a href={`/admin/employees/${String(state.data.id)}`} className="mt-3 inline-block text-sm font-medium underline">
          Open {String(state.data.email ?? "employee")} →
        </a>
      ) : null}
    </div>
  );
}

function LocationChecks({ locations, selected, error }: { locations: { id: string; name: string }[]; selected: string[]; error?: string }) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium">Locations</legend>
      <div className="flex flex-wrap gap-4">
        {locations.map((l) => (
          <Checkbox key={l.id} name="locationIds[]" value={l.id} label={l.name} defaultChecked={selected.includes(l.id)} />
        ))}
      </div>
      {error ? <p className="mt-1 text-xs font-medium text-danger">{error}</p> : <p className="mt-1 text-xs text-muted">Roles with “all locations” ignore this.</p>}
    </fieldset>
  );
}

export function NewEmployeeForm({ roles, locations }: { roles: { key: string; name: string; description: string | null; allowed: boolean }[]; locations: { id: string; name: string }[] }) {
  return (
    <ActionForm action={createEmployeeAction} refresh={false}>
      {(state) => (
        <div className="space-y-4">
          {state.ok && state.data?.tempPassword ? null : (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Input label="Full name" name="name" required error={fieldError(state, "name")} autoComplete="off" />
                <Input label="Work email" name="email" type="email" required error={fieldError(state, "email")} autoComplete="off" />
                <Input label="Mobile phone" name="phone" type="tel" />
                <Input label="Job title" name="title" placeholder="e.g. Installer, Service advisor" />
                <Select label="Role" name="roleKey" required defaultValue="" placeholder="Choose a role…" options={roles.map((r) => ({ value: r.key, label: r.allowed ? r.name : `${r.name} (above your access)`, disabled: !r.allowed }))} error={fieldError(state, "roleKey")} hint="Controls what they can see and do" />
                <Select label="Department" name="department" defaultValue="" placeholder="—" options={["production", "sales", "office", "inventory", "marketing", "management"].map((d) => ({ value: d, label: d[0].toUpperCase() + d.slice(1) }))} />
              </div>
              <LocationChecks locations={locations} selected={locations.length === 1 ? [locations[0].id] : []} error={fieldError(state, "locationIds")} />
              <Checkbox name="isInstaller" label="Installer" hint="Appears in scheduling and can be assigned to jobs" />
              <SubmitButton pendingLabel="Creating…">Create account</SubmitButton>
            </>
          )}
          <TempPassword state={state} />
        </div>
      )}
    </ActionForm>
  );
}

export function ProfileForm({ userId, p, canCost }: { userId: string; p: { name: string; phone: string | null; title: string | null; department: string | null; employmentType: string; hireDate: string | null; hourlyCostCents: number; skills: string[]; color: string; isInstaller: boolean; notes: string | null }; canCost: boolean }) {
  return (
    <ActionForm action={updateProfileAction} successMessage="Profile saved.">
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="userId" value={userId} />
          <Input label="Full name" name="name" defaultValue={p.name} required error={fieldError(state, "name")} />
          <Input label="Phone" name="phone" defaultValue={p.phone ?? ""} />
          <Input label="Title" name="title" defaultValue={p.title ?? ""} />
          <Input label="Department" name="department" defaultValue={p.department ?? ""} />
          <Select
            label="Employment type"
            name="employmentType"
            defaultValue={p.employmentType}
            options={[
              { value: "full_time", label: "Full-time" },
              { value: "part_time", label: "Part-time" },
              { value: "contractor", label: "Contractor" },
              { value: "seasonal", label: "Seasonal" },
            ]}
          />
          <Input label="Hire date" name="hireDate" type="date" defaultValue={p.hireDate ?? ""} />
          {canCost ? <Input label="Hourly cost (loaded)" name="hourlyCost" inputMode="decimal" defaultValue={(p.hourlyCostCents / 100).toFixed(2)} hint="Used for labor cost and job profitability" error={fieldError(state, "hourlyCost")} /> : null}
          <div>
            <label htmlFor="color" className="mb-1 block text-sm font-medium">
              Calendar color
            </label>
            <input id="color" name="color" type="color" defaultValue={p.color} className="h-10 w-20 cursor-pointer rounded-lg border border-border-strong bg-surface p-1" />
          </div>
          <Input label="Skills" name="skills" defaultValue={p.skills.join(", ")} hint="Comma separated — e.g. automotive, windshield, architectural, removal (used to match bookings)" wrapperClassName="sm:col-span-2" />
          <Checkbox name="isInstaller" label="Installer" hint="Available for scheduling and job assignment" defaultChecked={p.isInstaller} />
          <Textarea label="Internal notes" name="notes" defaultValue={p.notes ?? ""} wrapperClassName="sm:col-span-2" rows={2} />
          <div className="sm:col-span-2">
            <SubmitButton pendingLabel="Saving…">Save profile</SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}

export function CertificationForm({ userId }: { userId: string }) {
  return (
    <ActionForm action={addCertificationAction} resetOnSuccess>
      {(state) => (
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_160px_auto] sm:items-end">
          <input type="hidden" name="userId" value={userId} />
          <Input label="Certification" name="name" required error={fieldError(state, "name")} placeholder="Only verified credentials" />
          <Input label="Issuer" name="issuer" />
          <Input label="Expires" name="expiresOn" type="date" />
          <SubmitButton size="md" variant="outline">
            Add
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function RemoveCertification({ userId, index }: { userId: string; index: number }) {
  return (
    <ActionForm action={removeCertificationAction} showStatus={false}>
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="index" value={index} />
      <button type="submit" className="rounded p-1 text-muted hover:bg-surface-2 hover:text-danger" aria-label="Remove certification">
        <X className="size-4" />
      </button>
    </ActionForm>
  );
}

export function AccessForm({ userId, roleKey, isActive, selected, roles, locations, self }: { userId: string; roleKey: string; isActive: boolean; selected: string[]; roles: { key: string; name: string; allowed: boolean }[]; locations: { id: string; name: string }[]; self: boolean }) {
  return (
    <ActionForm action={updateAccessAction} successMessage="Access updated.">
      {(state) => (
        <div className="space-y-4">
          <input type="hidden" name="userId" value={userId} />
          <Select label="Role" name="roleKey" defaultValue={roleKey} options={roles.map((r) => ({ value: r.key, label: r.allowed ? r.name : `${r.name} (above your access)`, disabled: !r.allowed && r.key !== roleKey }))} disabled={self} hint={self ? "You can’t change your own role." : undefined} />
          {self ? <input type="hidden" name="roleKey" value={roleKey} /> : null}
          <LocationChecks locations={locations} selected={selected} error={fieldError(state, "locationIds")} />
          {self ? <input type="hidden" name="isActive" value="on" /> : <Checkbox name="isActive" label="Account active" hint="Inactive accounts can’t sign in; existing sessions end immediately." defaultChecked={isActive} />}
          <SubmitButton pendingLabel="Saving…">Save access</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function ResetPasswordForm({ userId, name }: { userId: string; name: string }) {
  return (
    <ActionForm action={resetPasswordAction}>
      {(state) => (
        <div>
          <input type="hidden" name="userId" value={userId} />
          <p className="text-sm text-muted">Issues a new temporary password and signs {name} out of every device.</p>
          <ConfirmSubmit variant="outline" size="sm" className="mt-3" message={`Reset ${name}'s password and sign them out everywhere?`}>
            Reset password
          </ConfirmSubmit>
          <TempPassword state={state} />
        </div>
      )}
    </ActionForm>
  );
}

export function HoursForm({ userId, hours }: { userId: string; hours: Record<string, { open: string; close: string } | null> }) {
  const [on, setOn] = useState<boolean[]>(WEEKDAYS.map((_, d) => Boolean(hours[String(d)])));
  return (
    <ActionForm action={setHoursAction} successMessage="Working hours saved.">
      <input type="hidden" name="userId" value={userId} />
      <div className="divide-y divide-border">
        {WEEKDAYS.map((name, d) => (
          <div key={d} className="flex flex-wrap items-center gap-3 py-2.5">
            <label className="flex w-36 items-center gap-2 text-sm font-medium">
              <input type="checkbox" name={`on_${d}`} checked={on[d]} onChange={(e) => setOn((o) => o.map((v, i) => (i === d ? e.target.checked : v)))} className="size-4 accent-[var(--brand)]" />
              {name}
            </label>
            {on[d] ? (
              <div className="flex items-center gap-2 text-sm">
                <input type="time" name={`open_${d}`} defaultValue={hours[String(d)]?.open ?? "08:00"} aria-label={`${name} start`} className="h-9 rounded-lg border border-border-strong bg-surface px-2" />
                <span className="text-muted">to</span>
                <input type="time" name={`close_${d}`} defaultValue={hours[String(d)]?.close ?? "17:00"} aria-label={`${name} end`} className="h-9 rounded-lg border border-border-strong bg-surface px-2" />
              </div>
            ) : (
              <span className="text-sm text-faint">Off</span>
            )}
          </div>
        ))}
      </div>
      <SubmitButton className="mt-4" pendingLabel="Saving…">
        Save hours
      </SubmitButton>
    </ActionForm>
  );
}

export function TimeOffForm({ userId, canApprove, today }: { userId: string; canApprove: boolean; today: string }) {
  const [allDay, setAllDay] = useState(true);
  return (
    <ActionForm action={requestTimeOffAction} resetOnSuccess>
      {(state) => (
        <div className="grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="userId" value={userId} />
          <Input label="From" name="startsOn" type="date" defaultValue={today} required error={fieldError(state, "startsOn")} />
          <Input label="To" name="endsOn" type="date" defaultValue={today} required error={fieldError(state, "endsOn")} />
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" name="allDay" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} className="size-4 accent-[var(--brand)]" /> All day
          </label>
          {!allDay ? (
            <>
              <Input label="Start time (first day)" name="startTime" type="time" defaultValue="12:00" />
              <Input label="End time (last day)" name="endTime" type="time" defaultValue="17:00" />
            </>
          ) : null}
          <Input label="Reason" name="reason" wrapperClassName="sm:col-span-2" placeholder="Optional" />
          {canApprove ? <Checkbox name="approve" label="Approve now" hint="Blocks these hours in online booking immediately" /> : null}
          <div className="sm:col-span-2">
            <SubmitButton size="sm" pendingLabel="Saving…">
              Add time off
            </SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}

export function DecideTimeOff({ id, userId }: { id: string; userId: string }) {
  return (
    <div className="flex gap-1.5">
      {(["approve", "deny"] as const).map((d) => (
        <ActionForm key={d} action={decideTimeOffAction} showStatus={false}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="userId" value={userId} />
          <input type="hidden" name="decision" value={d} />
          <SubmitButton size="xs" variant={d === "approve" ? "success" : "outline"}>
            {d === "approve" ? "Approve" : "Deny"}
          </SubmitButton>
        </ActionForm>
      ))}
    </div>
  );
}

export function CommissionRulesForm({ userId, rules }: { userId: string; rules: { salesBps: number; installBps: number; flatPerJobCents: number } }) {
  return (
    <ActionForm action={commissionRulesAction} successMessage="Commission rules saved.">
      {(state) => (
        <div className="grid gap-3 sm:grid-cols-3">
          <input type="hidden" name="userId" value={userId} />
          <Input label="Sales commission %" name="salesPct" type="number" step="0.01" min={0} max={50} defaultValue={rules.salesBps / 100} hint="Of pre-tax price on jobs from estimates they created" error={fieldError(state, "salesPct")} />
          <Input label="Install commission %" name="installPct" type="number" step="0.01" min={0} max={50} defaultValue={rules.installBps / 100} hint="Of pre-tax price on jobs they’re assigned to" error={fieldError(state, "installPct")} />
          <Input label="Flat per job" name="flat" inputMode="decimal" defaultValue={(rules.flatPerJobCents / 100).toFixed(2)} hint="Per completed job they’re assigned to" error={fieldError(state, "flat")} />
          <div className="sm:col-span-3">
            <SubmitButton size="sm" variant="outline">
              Save rules
            </SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}

export function CalculateCommissionsForm({ userId, range, from, to }: { userId?: string; range: string; from: string; to: string }) {
  return (
    <ActionForm action={calculateCommissionsAction}>
      <input type="hidden" name="userId" value={userId ?? ""} />
      <input type="hidden" name="range" value={range} />
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="to" value={to} />
      <SubmitButton size="sm" pendingLabel="Calculating…">
        Calculate commissions for period
      </SubmitButton>
    </ActionForm>
  );
}

export function ApproveCommissionsForm({ userId, records }: { userId: string; records: { id: string; label: string; amount: string }[] }) {
  return (
    <ActionForm action={approveCommissionsAction}>
      {(state) => (
        <div>
          <input type="hidden" name="userId" value={userId} />
          <ul className="max-h-64 divide-y divide-border overflow-auto rounded-lg border border-border">
            {records.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <label className="flex min-w-0 items-center gap-2">
                  <input type="checkbox" name="ids[]" value={r.id} defaultChecked className="size-4 accent-[var(--brand)]" />
                  <span className="truncate">{r.label}</span>
                </label>
                <span className="tabular shrink-0 font-medium">{r.amount}</span>
              </li>
            ))}
          </ul>
          {fieldError(state, "ids") ? <p className="mt-1 text-xs text-danger">{fieldError(state, "ids")}</p> : null}
          <SubmitButton size="sm" variant="success" className="mt-3" pendingLabel="Approving…">
            Approve selected
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}
