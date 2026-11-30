"use client";

import { useState } from "react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/field";
import type { locations as locationsTable, WeeklyHours } from "@/lib/db/schema";
import { saveLocation, saveLocationTax, saveBookingRules, saveBay, addClosure } from "@/app/admin/settings/locations/actions";
import { FormFooter, type Onboard } from "./form-footer";
import { bpsToPercentInput, COMMON_TIMEZONES, WEEKDAYS } from "./format";

type Location = typeof locationsTable.$inferSelect;

function HoursEditor({ hours, errors }: { hours: WeeklyHours; errors: (k: string) => string | undefined }) {
  const [closed, setClosed] = useState<Record<string, boolean>>(Object.fromEntries(WEEKDAYS.map((d) => [d.key, !hours[d.key]])));
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold">Weekly hours</legend>
      <div className="divide-y divide-border rounded-lg border border-border">
        {WEEKDAYS.map((d) => {
          const h = hours[d.key];
          const err = errors(`open_${d.key}`);
          return (
            <div key={d.key} className="grid grid-cols-[110px_1fr] items-center gap-3 px-3 py-2 sm:grid-cols-[130px_120px_1fr]">
              <span className="text-sm font-medium">{d.label}</span>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name={`closed_${d.key}`} checked={closed[d.key]} onChange={(e) => setClosed({ ...closed, [d.key]: e.target.checked })} className="size-4 accent-[var(--brand)]" />
                Closed
              </label>
              <div className="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-1">
                <input type="time" name={`open_${d.key}`} aria-label={`${d.label} opens`} defaultValue={h?.open ?? "09:00"} disabled={closed[d.key]} className="h-9 rounded-lg border border-border-strong bg-surface px-2 text-sm disabled:opacity-40" />
                <span className="text-muted">to</span>
                <input type="time" name={`close_${d.key}`} aria-label={`${d.label} closes`} defaultValue={h?.close ?? "17:00"} disabled={closed[d.key]} className="h-9 rounded-lg border border-border-strong bg-surface px-2 text-sm disabled:opacity-40" />
                {err ? <span className="text-xs font-medium text-danger">{err}</span> : null}
              </div>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

export function LocationForm({ location, defaultTimezone, onboarding }: { location?: Location; defaultTimezone: string; onboarding?: Onboard }) {
  const tz = location?.timezone ?? defaultTimezone;
  const tzOptions = COMMON_TIMEZONES.some((z) => z.value === tz) ? COMMON_TIMEZONES : [{ value: tz, label: tz }, ...COMMON_TIMEZONES];
  return (
    <ActionForm action={saveLocation} successMessage="Saved." redirectTo={(s) => onboarding?.nextHref ?? (!location && s.data?.id ? `/admin/settings/locations/${String(s.data.id)}` : undefined)}>
      {(state) => (
        <div className="space-y-5">
          {location ? <input type="hidden" name="id" value={location.id} /> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Location name" name="name" required defaultValue={location?.name ?? ""} error={fieldError(state, "name")} />
            <Input label="URL slug" name="slug" defaultValue={location?.slug ?? ""} hint="Used in /locations/<slug>" error={fieldError(state, "slug")} />
            <Input label="Street address" name="addressLine1" defaultValue={location?.addressLine1 ?? ""} wrapperClassName="sm:col-span-2" />
            <Input label="Address line 2" name="addressLine2" defaultValue={location?.addressLine2 ?? ""} />
            <Input label="City" name="city" defaultValue={location?.city ?? ""} />
            <div className="grid grid-cols-2 gap-3">
              <Input label="State" name="state" defaultValue={location?.state ?? ""} />
              <Input label="ZIP" name="postalCode" defaultValue={location?.postalCode ?? ""} />
            </div>
            <Select label="Time zone" name="timezone" defaultValue={tz} options={tzOptions} error={fieldError(state, "timezone")} />
            <Input label="Phone" name="phone" type="tel" defaultValue={location?.phone ?? ""} />
            <Input label="Email" name="email" type="email" defaultValue={location?.email ?? ""} error={fieldError(state, "email")} />
          </div>
          <Textarea label="Description" name="description" defaultValue={location?.description ?? ""} hint="Shown on the location page" />
          <HoursEditor hours={location?.hours ?? { "1": { open: "09:00", close: "17:00" }, "2": { open: "09:00", close: "17:00" }, "3": { open: "09:00", close: "17:00" }, "4": { open: "09:00", close: "17:00" }, "5": { open: "09:00", close: "17:00" }, "6": null, "0": null }} errors={(k) => fieldError(state, k)} />
          <Checkbox name="isActive" label="Active (bookable and shown on the website)" defaultChecked={location?.isActive ?? true} />
          {fieldError(state, "isActive") ? <p className="text-xs font-medium text-danger">{fieldError(state, "isActive")}</p> : null}
          <FormFooter label={location ? "Save location" : "Create location"} onboarding={onboarding} />
        </div>
      )}
    </ActionForm>
  );
}

export function TaxForm({ location, onboarding }: { location: Location; onboarding?: Onboard }) {
  return (
    <ActionForm action={saveLocationTax} successMessage="Saved." redirectTo={onboarding?.nextHref}>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="id" value={location.id} />
          <Input label="Sales tax rate (%)" name="taxRate" inputMode="decimal" defaultValue={bpsToPercentInput(location.taxRateBps)} error={fieldError(state, "taxRate")} hint="Stored precisely, e.g. 8.25" wrapperClassName="max-w-xs" />
          <Checkbox name="taxLabor" label="Tax labor as well as materials" defaultChecked={location.taxLabor} hint="Check your state's rules for installation labor" />
          <FormFooter onboarding={onboarding} label="Save tax" />
        </div>
      )}
    </ActionForm>
  );
}

export function BookingRulesForm({ location, onboarding }: { location: Location; onboarding?: Onboard }) {
  const r = location.bookingRules;
  return (
    <ActionForm action={saveBookingRules} successMessage="Saved." redirectTo={onboarding?.nextHref}>
      {(state) => (
        <div className="space-y-4">
          <input type="hidden" name="id" value={location.id} />
          <div className="grid gap-4 sm:grid-cols-3">
            <Input label="Slot interval (min)" name="slotIntervalMin" inputMode="numeric" defaultValue={r.slotIntervalMin} error={fieldError(state, "slotIntervalMin")} hint="Start times offered" />
            <Input label="Buffer between jobs (min)" name="bufferMin" inputMode="numeric" defaultValue={r.bufferMin} error={fieldError(state, "bufferMin")} />
            <Input label="Lead time (hours)" name="leadTimeHours" inputMode="numeric" defaultValue={r.leadTimeHours} error={fieldError(state, "leadTimeHours")} hint="Earliest bookable time from now" />
            <Input label="Book up to (days ahead)" name="maxDaysAhead" inputMode="numeric" defaultValue={r.maxDaysAhead} error={fieldError(state, "maxDaysAhead")} />
            <Input label="Checkout hold (min)" name="holdMinutes" inputMode="numeric" defaultValue={r.holdMinutes} error={fieldError(state, "holdMinutes")} hint="Slot is held while paying the deposit" />
          </div>
          <Checkbox name="onlineBooking" label="Allow online booking at this location" defaultChecked={r.onlineBooking} />
          <FormFooter onboarding={onboarding} label="Save booking rules" />
        </div>
      )}
    </ActionForm>
  );
}

export function BayForm({ locationId, bay, nextPosition, onDone, onboarding }: { locationId: string; bay?: { id: string; name: string; capabilities: string[]; isActive: boolean; position: number }; nextPosition?: number; onDone?: () => void; onboarding?: Onboard }) {
  return (
    <ActionForm action={saveBay} successMessage="Saved." resetOnSuccess={!bay} onSuccess={() => onDone?.()} redirectTo={onboarding?.nextHref}>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="locationId" value={locationId} />
          {bay ? <input type="hidden" name="id" value={bay.id} /> : null}
          <div className="grid gap-3 sm:grid-cols-[1fr_100px]">
            <Input label="Bay name" name="name" required defaultValue={bay?.name ?? ""} error={fieldError(state, "name")} />
            <Input label="Order" name="position" inputMode="numeric" defaultValue={bay?.position ?? nextPosition ?? 0} error={fieldError(state, "position")} />
          </div>
          <Input label="Capabilities" name="capabilities" defaultValue={bay?.capabilities.join(", ") ?? "automotive"} hint="Comma separated, e.g. automotive, windshield, ppf" />
          <Checkbox name="isActive" label="Active" defaultChecked={bay?.isActive ?? true} />
          <SubmitButton size="sm">{onboarding ? "Add bay & continue" : bay ? "Save bay" : "Add bay"}</SubmitButton>
          {onboarding ? <input type="hidden" name="_onboarding" value={onboarding.step} /> : null}
        </div>
      )}
    </ActionForm>
  );
}

export function ClosureForm({ locationId, canAllLocations }: { locationId: string; canAllLocations: boolean }) {
  return (
    <ActionForm action={addClosure} successMessage="Added." resetOnSuccess>
      {(state) => (
        <div className="grid items-end gap-3 sm:grid-cols-[160px_1fr_auto]">
          <input type="hidden" name="scopeLocationId" value={locationId} />
          <Input label="Date" name="date" type="date" required error={fieldError(state, "date")} />
          <Input label="Reason" name="reason" required placeholder="e.g. Thanksgiving" error={fieldError(state, "reason")} />
          <SubmitButton size="md" variant="outline">
            Add closure
          </SubmitButton>
          {canAllLocations ? <Checkbox name="allLocations" label="Close every location on this date" className="sm:col-span-3" /> : null}
        </div>
      )}
    </ActionForm>
  );
}
