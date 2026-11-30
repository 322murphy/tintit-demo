"use client";

import { useEffect, useState } from "react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/field";
import { captureAttribution, track } from "@/components/site/track";
import { submitContact } from "./actions";

const field = "min-h-12 rounded-sm bg-bg text-[15px]";

export function ContactForm({ topics, locations, defaultTopic, companyName }: { topics: { value: string; label: string }[]; locations: { id: string; name: string }[]; defaultTopic: string; companyName: string }) {
  const [attribution, setAttribution] = useState("");
  useEffect(() => {
    setAttribution(JSON.stringify(captureAttribution()));
  }, []);

  return (
    <ActionForm action={submitContact} resetOnSuccess refresh={false} onSuccess={(s) => track("lead_submitted", { source: "contact", topic: String(s.data?.topic ?? "") })}>
      {(state) => (
        <div className="space-y-5">
          <input type="hidden" name="attribution" value={attribution} />
          <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
            <label>
              Company website
              <input type="text" name="company_website" tabIndex={-1} autoComplete="off" />
            </label>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <Input label="Name" name="name" required autoComplete="name" className={field} error={fieldError(state, "name")} wrapperClassName="sm:col-span-2" />
            <Input label="Email" name="email" type="email" autoComplete="email" className={field} error={fieldError(state, "email")} />
            <Input label="Mobile phone" name="phone" type="tel" autoComplete="tel" className={field} error={fieldError(state, "phone")} />
            <Select label="What can we help with?" name="topic" required options={topics} defaultValue={defaultTopic} className={field} error={fieldError(state, "topic")} />
            {locations.length > 1 ? (
              <Select label="Preferred location" name="locationId" options={locations.map((l) => ({ value: l.id, label: l.name }))} placeholder="No preference" className={field} error={fieldError(state, "locationId")} />
            ) : (
              <Select
                label="Best way to reach you"
                name="preferredContact"
                options={[
                  { value: "sms", label: "Text message" },
                  { value: "phone", label: "Phone call" },
                  { value: "email", label: "Email" },
                ]}
                defaultValue="sms"
                className={field}
                error={fieldError(state, "preferredContact")}
              />
            )}
          </div>
          {locations.length > 1 ? (
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-fg">Best way to reach you</legend>
              <div className="flex flex-wrap gap-2">
                {[
                  { value: "sms", label: "Text message" },
                  { value: "phone", label: "Phone call" },
                  { value: "email", label: "Email" },
                ].map((o, i) => (
                  <label key={o.value} className="relative">
                    <input type="radio" name="preferredContact" value={o.value} defaultChecked={i === 0} className="peer sr-only" />
                    <span className="flex min-h-11 cursor-pointer items-center rounded-sm border border-white/15 px-4 text-sm text-fg/80 transition-colors peer-checked:border-brand peer-checked:bg-brand/10 peer-checked:text-fg peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring">
                      {o.label}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
          <Textarea label="Message" name="message" required rows={5} className="rounded-sm bg-bg text-[15px]" placeholder="Vehicle, windows or property details, timing, questions…" error={fieldError(state, "message")} />
          <fieldset className="space-y-3 rounded-sm border border-border p-4">
            <legend className="px-1 text-xs font-semibold uppercase tracking-[0.18em] text-faint">Optional updates</legend>
            <Checkbox name="marketingEmail" label={`Email me occasional offers and tips from ${companyName}`} hint="Unsubscribe anytime." />
            <Checkbox name="marketingSms" label="Text me occasional offers" hint="Message & data rates may apply. Reply STOP to opt out." />
          </fieldset>
          <p className="text-xs leading-relaxed text-faint">We&apos;ll only use your details to respond to this message unless you opt in above.</p>
          <SubmitButton size="lg" pendingLabel="Sending…" className="w-full rounded-sm font-display text-base uppercase tracking-[0.12em] sm:w-auto">
            Send message
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}
