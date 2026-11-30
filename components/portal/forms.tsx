"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { ExternalLink, Send, Star } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Input, Select, Textarea } from "@/components/ui/field";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ActionState } from "@/lib/action";
import { addPortalProperty, addPortalVehicle, savePreferences, saveProfile, sendPortalMessage, submitFeedback, submitWarrantyClaim } from "@/app/portal/actions";

export function ProfileForm({ firstName, lastName, phone, email }: { firstName: string; lastName: string; phone: string; email: string }) {
  return (
    <ActionForm action={saveProfile} successMessage="Profile saved.">
      {(state) => (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="First name" name="firstName" defaultValue={firstName} required error={fieldError(state, "firstName")} autoComplete="given-name" />
            <Input label="Last name" name="lastName" defaultValue={lastName} required error={fieldError(state, "lastName")} autoComplete="family-name" />
            <Input label="Mobile phone" name="phone" type="tel" defaultValue={phone} error={fieldError(state, "phone")} autoComplete="tel" />
            <Input label="Email" name="emailDisplay" value={email} readOnly disabled hint="This is your sign-in email. Contact us to change it." />
          </div>
          <SubmitButton pendingLabel="Saving…">Save profile</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function PreferencesForm({ marketingEmail, marketingSms, serviceSms }: { marketingEmail: boolean; marketingSms: boolean; serviceSms: boolean }) {
  return (
    <ActionForm action={savePreferences} successMessage="Preferences saved.">
      <div className="space-y-4">
        <Toggle name="serviceSms" defaultChecked={serviceSms} label="Appointment & service texts" hint="Confirmations, reminders and pickup notices. Turning this off means you'll only hear from us by email." />
        <Toggle name="marketingSms" defaultChecked={marketingSms} label="Offers by text" hint="Occasional promotions. Reply STOP anytime." />
        <Toggle name="marketingEmail" defaultChecked={marketingEmail} label="Offers & tips by email" hint="Seasonal offers and care tips. Unsubscribe anytime." />
        <SubmitButton pendingLabel="Saving…">Save preferences</SubmitButton>
      </div>
    </ActionForm>
  );
}

function Toggle({ name, label, hint, defaultChecked }: { name: string; label: string; hint: string; defaultChecked: boolean }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-border p-4">
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        <span className="mt-0.5 block text-xs text-muted">{hint}</span>
      </span>
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="mt-1 size-5 shrink-0 accent-[#121214]" />
    </label>
  );
}

export function VehicleForm() {
  return (
    <ActionForm action={addPortalVehicle} resetOnSuccess successMessage="Vehicle added.">
      {(state) => (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Input label="Year" name="year" inputMode="numeric" maxLength={4} error={fieldError(state, "year")} />
            <Input label="Make" name="make" required error={fieldError(state, "make")} />
            <Input label="Model" name="model" required error={fieldError(state, "model")} />
            <Input label="Color" name="color" />
            <Input label="Plate" name="plate" maxLength={12} />
            <Input label="VIN (optional)" name="vin" maxLength={17} className="font-mono uppercase" error={fieldError(state, "vin")} />
          </div>
          <SubmitButton pendingLabel="Adding…">Add vehicle</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function PropertyForm() {
  return (
    <ActionForm action={addPortalProperty} resetOnSuccess successMessage="Property added.">
      {(state) => (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Name" name="name" placeholder="e.g. Home, Lake house, Main office" required error={fieldError(state, "name")} />
            <Select
              label="Type"
              name="kind"
              defaultValue="residential"
              options={[
                { value: "residential", label: "Residential" },
                { value: "commercial", label: "Commercial" },
              ]}
            />
            <Input wrapperClassName="sm:col-span-2" label="Street address" name="line1" required error={fieldError(state, "line1")} autoComplete="street-address" />
            <Input label="City" name="city" autoComplete="address-level2" />
            <div className="grid grid-cols-2 gap-3">
              <Input label="State" name="state" autoComplete="address-level1" />
              <Input label="ZIP" name="postalCode" autoComplete="postal-code" />
            </div>
          </div>
          <SubmitButton pendingLabel="Adding…">Add property</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function MessageForm() {
  return (
    <ActionForm action={sendPortalMessage} resetOnSuccess showStatus={false}>
      {(state) => (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label htmlFor="msg-body" className="sr-only">
              Message
            </label>
            <textarea id="msg-body" name="body" rows={2} required placeholder="Write a message to the shop…" className="block w-full rounded-xl border border-border-strong bg-surface px-3 py-2.5 text-sm focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/30" />
            {state.error && !state.ok ? <p className="mt-1 text-xs font-medium text-danger">{fieldError(state, "body") ?? state.error}</p> : null}
          </div>
          <SubmitButton pendingLabel="Sending…" className="h-11">
            <Send className="size-4" aria-hidden /> Send
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function FeedbackForm({ jobs }: { jobs: { id: string; label: string }[] }) {
  const [state, action, pending] = useActionState(submitFeedback, { ok: false } as ActionState);
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const done = state.ok;
  const reviewUrl = state.data?.reviewUrl as string | null | undefined;
  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);

  if (done) {
    return (
      <div className="space-y-4 text-sm">
        <p role="status" className="rounded-xl bg-success-bg px-4 py-3 text-success">
          {state.data?.complaint ? "Thank you for telling us. A manager will reach out personally to make this right." : "Thank you — we really appreciate it."}
        </p>
        {reviewUrl ? (
          <div className="rounded-xl border border-border p-4">
            <p className="font-semibold">Would you share your experience publicly?</p>
            <p className="mt-1 text-muted">Honest reviews — good or bad — help other people choose a shop.</p>
            <a href={reviewUrl} target="_blank" rel="noopener noreferrer" className={buttonClass("primary", "md", "mt-3")}>
              Leave a review <ExternalLink className="size-4" aria-hidden />
            </a>
          </div>
        ) : null}
      </div>
    );
  }
  return (
    <form ref={formRef} action={action} className="space-y-5" noValidate>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">How did we do?</legend>
        <div className="flex gap-1" onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className="cursor-pointer" onMouseEnter={() => setHover(n)}>
              <input type="radio" name="rating" value={n} className="peer sr-only" onChange={() => setRating(n)} />
              <Star className={cn("size-10 transition-colors peer-focus-visible:outline-2", (hover || rating) >= n ? "fill-[#f5c400] text-[#c9a400]" : "text-border-strong")} aria-hidden />
              <span className="sr-only">
                {n} star{n === 1 ? "" : "s"}
              </span>
            </label>
          ))}
        </div>
        {fieldError(state, "rating") ? <p className="mt-1 text-xs font-medium text-danger">{fieldError(state, "rating")}</p> : null}
      </fieldset>
      {jobs.length ? <Select label="Which visit? (optional)" name="jobId" placeholder="General feedback" options={jobs.map((j) => ({ value: j.id, label: j.label }))} /> : null}
      <Textarea label="Tell us more (optional)" name="comment" rows={4} />
      {state.error && !state.ok ? <p className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">{state.error}</p> : null}
      <button type="submit" disabled={pending} className={buttonClass("primary", "lg")}>
        Send feedback
      </button>
    </form>
  );
}

const ISSUE_TYPES = ["Bubbling", "Peeling or lifting edge", "Discoloration", "Scratches or haze", "Contamination under film", "Other"];

export function ClaimForm({ warranties }: { warranties: { id: string; label: string }[] }) {
  const [state, action, pending] = useActionState(submitWarrantyClaim, { ok: false } as ActionState);
  return (
    <form action={action} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Warranty" name="warrantyId" options={warranties.map((w) => ({ value: w.id, label: w.label }))} error={fieldError(state, "warrantyId")} />
        <Select label="What's happening?" name="issueType" options={ISSUE_TYPES.map((t) => ({ value: t, label: t }))} error={fieldError(state, "issueType")} />
      </div>
      <Textarea label="Describe the issue" name="description" rows={4} required placeholder="Which window, when you noticed it, anything that might help…" error={fieldError(state, "description")} />
      <div>
        <label htmlFor="claim-photo" className="mb-1 block text-sm font-medium">
          Photo (optional)
        </label>
        <input id="claim-photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp,image/heic" className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-surface-3 file:px-3 file:py-2 file:text-sm file:font-semibold" />
        <p className="mt-1 text-xs text-muted">JPG, PNG, WEBP or HEIC up to 10 MB.</p>
      </div>
      {state.error && !state.ok ? <p className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">{state.error}</p> : null}
      <button type="submit" disabled={pending} className={buttonClass("primary", "lg")}>
        Submit claim
      </button>
    </form>
  );
}
