"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { CalendarCheck, Clock, CreditCard, Loader2, MapPin, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatCents } from "@/lib/money";
import { buttonClass } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/field";
import { track } from "@/components/site/track";
import type { ActionState } from "@/lib/action";
import { confirmBooking, loadBookingDates, loadBookingSlots } from "@/app/(site)/book/actions";
import { SlotPicker, type PickedSlot } from "./slot-picker";

export type BookingLocation = { id: string; name: string; address: string };

export type BookingWizardProps = {
  mode: "estimate" | "consultation";
  token?: string;
  locations: BookingLocation[];
  summary: { service: string; detail?: string | null; durationLabel: string; depositCents: number; holdMinutes: number };
  policies: { cancellation: string; booking: string };
  contact: { signedInAs: string | null };
};

export function BookingWizard({ mode, token, locations, summary, policies, contact }: BookingWizardProps) {
  const [locationId, setLocationId] = useState(locations[0]?.id ?? "");
  const [slot, setSlot] = useState<PickedSlot | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [state, action, pending] = useActionState(confirmBooking, { ok: false } as ActionState);
  const started = useRef(false);
  const reviewRef = useRef<HTMLDivElement>(null);
  const loc = locations.find((l) => l.id === locationId);
  const modeArgs = mode === "estimate" ? { mode, token } : { mode, locationId };

  const begin = () => {
    if (started.current) return;
    started.current = true;
    track("appointment_started", { kind: mode });
  };

  const seen = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!state.at || seen.current === state.at || state.ok) return;
    seen.current = state.at;
    if (/taken|overlap|not available/i.test(state.error ?? "")) {
      setSlot(null);
      setRefreshKey((k) => k + 1);
    }
  }, [state]);

  const pick = (s: PickedSlot | null) => {
    begin();
    setSlot(s);
    if (s) requestAnimationFrame(() => reviewRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  };

  const deposit = summary.depositCents > 0;
  const err = (k: string) => state.fieldErrors?.[k];
  let n = 0;

  return (
    <div className="mx-auto grid max-w-6xl gap-10 px-4 pb-36 pt-8 sm:px-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:pb-16">
      <div className="min-w-0 space-y-10">
        {mode === "consultation" && locations.length > 1 ? (
          <Section n={++n} title="Choose a studio" description="Your consultation is scheduled from the studio nearest you.">
            <div className="grid gap-3 sm:grid-cols-2">
              {locations.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  aria-pressed={l.id === locationId}
                  onClick={() => {
                    begin();
                    setLocationId(l.id);
                    setSlot(null);
                  }}
                  className={cn("rounded-2xl border bg-surface p-4 text-left transition-colors hover:border-border-strong", l.id === locationId ? "border-brand ring-2 ring-brand" : "border-border")}
                >
                  <p className="font-display text-lg font-bold uppercase">{l.name}</p>
                  <p className="mt-0.5 text-sm text-muted">{l.address}</p>
                </button>
              ))}
            </div>
          </Section>
        ) : null}

        <Section n={++n} title="Pick a day & time" description={mode === "estimate" ? `Showing times that fit your ${summary.durationLabel.toLowerCase().replace("about ", "")} install.` : "Consultations take about an hour."}>
          <SlotPicker
            key={`${locationId}`}
            loadDates={() => loadBookingDates(modeArgs)}
            loadSlots={(dateKey) => loadBookingSlots({ ...modeArgs, dateKey })}
            value={slot}
            onChange={pick}
            refreshKey={refreshKey}
          />
        </Section>

        <div ref={reviewRef} className="scroll-mt-28">
          <Section n={++n} title="Review & confirm">
            <form action={action} noValidate className="space-y-6">
              <input type="hidden" name="mode" value={mode} />
              {token ? <input type="hidden" name="token" value={token} /> : null}
              <input type="hidden" name="locationId" value={locationId} />
              <input type="hidden" name="startsAt" value={slot?.start ?? ""} />

              {mode === "consultation" ? (
                <div className="space-y-4">
                  <fieldset>
                    <legend className="mb-2 text-sm font-medium">Property</legend>
                    <div className="flex gap-2">
                      {(["residential", "commercial"] as const).map((k) => (
                        <label key={k} className="cursor-pointer">
                          <input type="radio" name="propertyKind" value={k} defaultChecked={k === "residential"} className="peer sr-only" />
                          <span className="inline-flex min-h-11 items-center rounded-full border border-border-strong px-4 text-sm font-semibold peer-checked:border-brand peer-checked:bg-brand peer-checked:text-brand-ink peer-focus-visible:outline-2">{k === "residential" ? "Home" : "Business"}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  {contact.signedInAs ? (
                    <p className="text-sm text-muted">
                      Booking as <span className="font-semibold text-fg">{contact.signedInAs}</span>
                    </p>
                  ) : (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Input label="First name" name="firstName" required autoComplete="given-name" error={err("firstName")} className="h-12 text-base" />
                      <Input label="Last name" name="lastName" required autoComplete="family-name" error={err("lastName")} className="h-12 text-base" />
                      <Input label="Email" name="email" type="email" required autoComplete="email" error={err("email")} className="h-12 text-base" />
                      <Input label="Mobile phone" name="phone" type="tel" required autoComplete="tel" error={err("phone")} className="h-12 text-base" />
                    </div>
                  )}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input wrapperClassName="sm:col-span-2" label="Business name (if commercial)" name="companyName" autoComplete="organization" error={err("companyName")} className="h-12 text-base" />
                    <Input wrapperClassName="sm:col-span-2" label="Property address" name="line1" required autoComplete="street-address" error={err("line1")} className="h-12 text-base" />
                    <Input label="City" name="city" autoComplete="address-level2" className="h-12 text-base" />
                    <div className="grid grid-cols-2 gap-3">
                      <Input label="State" name="state" autoComplete="address-level1" className="h-12 text-base" />
                      <Input label="ZIP" name="postalCode" autoComplete="postal-code" inputMode="numeric" className="h-12 text-base" />
                    </div>
                    <Textarea wrapperClassName="sm:col-span-2" label="What would you like to solve? (optional)" name="notes" rows={2} placeholder="e.g. west-facing living room gets too hot" />
                  </div>
                </div>
              ) : null}

              <div className="rounded-2xl border border-border bg-surface p-4 text-sm">
                {policies.cancellation ? <p className="text-muted">{policies.cancellation}</p> : null}
                <label className="mt-3 flex cursor-pointer items-start gap-3">
                  <input type="checkbox" name="agree" className="mt-0.5 size-5 shrink-0 accent-[var(--brand)]" />
                  <span>{policies.booking || "I agree to the booking terms and cancellation policy."}</span>
                </label>
                {err("agree") ? <p className="mt-1 text-xs font-medium text-danger">{err("agree")}</p> : null}
              </div>

              {deposit ? (
                <p className="flex items-start gap-2 rounded-xl bg-brand/10 px-4 py-3 text-sm ring-1 ring-brand/30">
                  <CreditCard className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
                  <span>
                    We&apos;re holding this time for <strong>{summary.holdMinutes} minutes</strong> while you pay the <strong>{formatCents(summary.depositCents)}</strong> deposit. It&apos;s applied to your final invoice.
                  </span>
                </p>
              ) : null}

              {state.error && !state.ok ? (
                <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">
                  {state.error}
                </p>
              ) : null}

              <button type="submit" disabled={!slot || pending} className={buttonClass("primary", "xl", "hidden w-full lg:inline-flex lg:w-auto")}>
                {pending ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <CalendarCheck className="size-5" aria-hidden />}
                {deposit ? `Hold time & pay ${formatCents(summary.depositCents)} deposit` : "Confirm booking"}
              </button>
              <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-bg/95 px-4 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-3 backdrop-blur lg:hidden">
                <div className="mx-auto flex max-w-xl items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{slot ? `${slot.dateLabel.split(",")[0]} · ${slot.label}` : "Pick a time"}</p>
                    <p className="truncate text-xs text-muted">{deposit ? `${formatCents(summary.depositCents)} deposit to hold` : (loc?.name ?? "")}</p>
                  </div>
                  <button type="submit" disabled={!slot || pending} className={buttonClass("primary", "lg", "h-12 shrink-0")}>
                    {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} {deposit ? "Pay deposit" : "Confirm"}
                  </button>
                </div>
              </div>
            </form>
          </Section>
        </div>
      </div>

      <aside className="hidden lg:block" aria-label="Booking summary">
        <div className="sticky top-[calc(72px+1.5rem)] rounded-3xl border border-border bg-surface p-5 xl:top-[calc(80px+1.5rem)]">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-muted">Your booking</p>
          <p className="mt-3 font-display text-xl font-bold uppercase leading-tight">{summary.service}</p>
          {summary.detail ? <p className="mt-1 text-sm text-muted">{summary.detail}</p> : null}
          <dl className="mt-4 space-y-3 text-sm">
            <Item icon={CalendarCheck} label="When" value={slot ? `${slot.dateLabel} · ${slot.label}` : "Choose a time"} />
            <Item icon={MapPin} label="Studio" value={loc ? `${loc.name} — ${loc.address}` : "—"} />
            <Item icon={Clock} label="Duration" value={summary.durationLabel} />
            <Item icon={ShieldCheck} label="Deposit" value={deposit ? `${formatCents(summary.depositCents)} due now` : "None"} />
          </dl>
        </div>
      </aside>
    </div>
  );
}

function Section({ n, title, description, children }: { n: number; title: string; description?: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-4 flex items-start gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand font-display text-base font-bold text-brand-ink">{n}</span>
        <div>
          <h2 className="font-display text-xl font-bold uppercase tracking-wide">{title}</h2>
          {description ? <p className="mt-0.5 text-sm text-muted">{description}</p> : null}
        </div>
      </div>
      {children}
    </section>
  );
}

function Item({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string }) {
  return (
    <div className="flex gap-3">
      <Icon className="mt-0.5 size-4 shrink-0 text-brand" />
      <div>
        <dt className="text-xs text-muted">{label}</dt>
        <dd className="font-medium">{value}</dd>
      </div>
    </div>
  );
}
