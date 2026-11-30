"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarCheck, CheckCircle2, Loader2 } from "lucide-react";
import { Input, Textarea } from "@/components/ui/field";
import { buttonClass } from "@/components/ui/button";
import { captureAttribution, track } from "@/components/site/track";
import type { ActionState } from "@/lib/action";
import { submitPropertyRequest } from "@/app/(site)/quote/actions";
import type { PrefillContact } from "./quote-wizard";
import { Consents, Honeypot, SectionTitle } from "./ui";
import { cn } from "@/lib/utils";

const TYPES = {
  residential: ["House", "Townhome", "Condo / apartment", "Sunroom or patio", "Other"],
  commercial: ["Office", "Retail / storefront", "Restaurant", "Medical / dental", "Warehouse / industrial", "Multi-site", "Other"],
};
const COUNTS = ["1–5", "6–10", "11–20", "21–40", "40+", "Not sure"];
const GOALS = ["Heat", "Glare", "Privacy", "Security", "UV / fading", "Decorative"];

export function PropertyRequest({ kind, locations, prefill, referral, onBack, onTouch }: { kind: "residential" | "commercial"; locations: { id: string; name: string; city: string | null }[]; prefill: PrefillContact; referral: string | null; onBack: () => void; onTouch: () => void }) {
  const [state, action, pending] = useActionState(submitPropertyRequest, { ok: false } as ActionState);
  const [attribution, setAttribution] = useState("{}");
  const [done, setDone] = useState(false);
  const handled = useRef<number | undefined>(undefined);
  useEffect(() => {
    setAttribution(JSON.stringify({ ...captureAttribution(), ...(referral ? { ref: referral } : {}) }));
  }, [referral]);
  useEffect(() => {
    if (!state.at || handled.current === state.at || !state.ok) return;
    handled.current = state.at;
    track("lead_submitted", { service: kind });
    setDone(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [state, kind]);
  const err = (k: string) => state.fieldErrors?.[k];

  if (done) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-border bg-surface p-8 text-center">
        <CheckCircle2 className="mx-auto size-14 text-brand" aria-hidden />
        <h2 className="mt-4 font-display text-3xl font-bold uppercase">Thanks — we&apos;re on it</h2>
        <p className="mt-3 text-muted">A {kind === "commercial" ? "commercial" : "residential"} specialist will review your request and reach out to confirm a visit. Want to lock in a time now?</p>
        <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
          <Link href="/book?kind=consultation" className={buttonClass("primary", "xl")}>
            <CalendarCheck className="size-5" aria-hidden /> Book a site consultation
          </Link>
          <Link href="/" className={buttonClass("outline", "xl")}>
            Back to home
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form action={action} noValidate className="relative mx-auto max-w-3xl space-y-8" onChange={onTouch}>
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="attribution" value={attribution} />
      <Honeypot />
      <div>
        <SectionTitle title="About the property" description="A rough idea is plenty — we measure everything precisely on site." />
        <div className="grid gap-4 sm:grid-cols-2">
          <Pick label="Property type" name="propertyType" options={TYPES[kind]} error={err("propertyType")} />
          <Pick label="Approximate number of windows" name="windowCount" options={COUNTS} error={err("windowCount")} />
          {kind === "commercial" ? <Input wrapperClassName="sm:col-span-2" label="Business name" name="companyName" required error={err("companyName")} className="h-12 text-base" autoComplete="organization" /> : null}
          <Input wrapperClassName="sm:col-span-2" label="Street address" name="line1" required error={err("line1")} className="h-12 text-base" autoComplete="street-address" />
          <Input label="City" name="city" className="h-12 text-base" autoComplete="address-level2" />
          <div className="grid grid-cols-2 gap-3">
            <Input label="State" name="state" className="h-12 text-base" autoComplete="address-level1" maxLength={40} />
            <Input label="ZIP" name="postalCode" className="h-12 text-base" autoComplete="postal-code" inputMode="numeric" maxLength={20} />
          </div>
          <Input wrapperClassName="sm:col-span-2" label="Rooms or areas" name="areas" placeholder={kind === "commercial" ? "e.g. lobby, conference rooms, west offices" : "e.g. living room, primary bedroom, sunroom"} className="h-12 text-base" />
        </div>
      </div>
      <fieldset>
        <legend className="font-display text-lg font-bold uppercase tracking-wide">What do you want to solve?</legend>
        <div className="mt-3 flex flex-wrap gap-2">
          {GOALS.map((g) => (
            <label key={g} className="cursor-pointer">
              <input type="checkbox" name="goals[]" value={g} className="peer sr-only" />
              <span className="inline-flex min-h-11 items-center rounded-full border border-border-strong bg-surface px-4 text-sm font-semibold transition-colors peer-checked:border-brand peer-checked:bg-brand peer-checked:text-brand-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2">{g}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4">
        <Input label="Preferred consultation days / times" name="preferredDates" placeholder="e.g. weekday mornings, or Sat Dec 12" className="h-12 text-base" />
        <Textarea label="Anything else we should know?" name="notes" rows={3} placeholder="Gate code, glass type, HOA rules…" />
      </div>
      <div>
        <SectionTitle title="Your details" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="First name" name="firstName" required defaultValue={prefill?.firstName} error={err("firstName")} className="h-12 text-base" autoComplete="given-name" />
          <Input label="Last name" name="lastName" required defaultValue={prefill?.lastName} error={err("lastName")} className="h-12 text-base" autoComplete="family-name" />
          <Input label="Email" name="email" type="email" required defaultValue={prefill?.email} error={err("email")} className="h-12 text-base" autoComplete="email" />
          <Input label="Mobile phone" name="phone" type="tel" required defaultValue={prefill?.phone} error={err("phone")} className="h-12 text-base" autoComplete="tel" />
          {locations.length > 1 ? <Pick label="Nearest studio" name="locationId" options={locations.map((l) => ({ value: l.id, label: [l.name, l.city].filter(Boolean).join(" — ") }))} placeholder="No preference" /> : null}
        </div>
      </div>
      <Consents />
      {state.error && !state.ok ? (
        <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      ) : null}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <button type="button" onClick={onBack} className={buttonClass("ghost", "lg")}>
          <ArrowLeft className="size-4" aria-hidden /> Back
        </button>
        <button type="submit" disabled={pending} className={buttonClass("primary", "xl")}>
          {pending ? <Loader2 className="size-5 animate-spin" aria-hidden /> : null} Request my consultation
        </button>
      </div>
    </form>
  );
}

function Pick({ label, name, options, error, placeholder = "Choose…" }: { label: string; name: string; options: (string | { value: string; label: string })[]; error?: string; placeholder?: string }) {
  return (
    <div>
      <label htmlFor={`pr-${name}`} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      <select id={`pr-${name}`} name={name} defaultValue="" aria-invalid={error ? true : undefined} className={cn("block h-12 w-full rounded-lg border border-border-strong bg-surface px-3 text-base text-fg focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/30", error && "border-danger")}>
        <option value="">{placeholder}</option>
        {options.map((o) => {
          const v = typeof o === "string" ? { value: o, label: o } : o;
          return (
            <option key={v.value} value={v.value}>
              {v.label}
            </option>
          );
        })}
      </select>
      {error ? <p className="mt-1 text-xs font-medium text-danger">{error}</p> : null}
    </div>
  );
}
