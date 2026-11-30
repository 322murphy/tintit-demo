"use client";

import { useState } from "react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Checkbox, Input, Select, Textarea, Label, inputClass } from "@/components/ui/field";
import { Alert } from "@/components/ui/primitives";
import { MediaPicker, type MediaOption } from "@/components/cms/media-picker";
import type { Settings } from "@/lib/settings";
import type { MarketingPrefs } from "@/lib/services/settings-admin";
import { FormFooter, type Onboard } from "./form-footer";
import { bpsToPercentInput, centsToInput, COMMON_TIMEZONES } from "./format";
import {
  markLegalReviewed,
  saveAi,
  saveAnalytics,
  saveArchitectural,
  saveBranding,
  saveCancellationHours,
  saveCompany,
  saveFilmWarranty,
  saveMarketingPreferences,
  saveNotifications,
  savePolicies,
  savePolicyText,
  savePricing,
  saveRegional,
  saveSequence,
} from "@/app/admin/settings/actions";

const grid = "grid gap-4 sm:grid-cols-2";

export function CompanyForm({ company, onboarding }: { company: Settings["company"]; onboarding?: Onboard }) {
  return (
    <ActionForm action={saveCompany} successMessage="Saved." redirectTo={onboarding?.nextHref}>
      {(state) => (
        <div className="space-y-5">
          <div className={grid}>
            <Input label="Business name" name="name" required defaultValue={company.name} error={fieldError(state, "name")} />
            <Input label="Legal name" name="legalName" defaultValue={company.legalName} hint="Shown on invoices and legal pages" />
            <Input label="Tagline" name="tagline" defaultValue={company.tagline} wrapperClassName="sm:col-span-2" />
            <Input label="Main phone" name="phone" type="tel" defaultValue={company.phone} error={fieldError(state, "phone")} />
            <Input label="SMS number" name="smsPhone" type="tel" defaultValue={company.smsPhone} hint="Number customers text (Twilio)" />
            <Input label="Email" name="email" type="email" defaultValue={company.email} error={fieldError(state, "email")} />
            <Input label="Website" name="website" type="url" defaultValue={company.website} placeholder="https://" error={fieldError(state, "website")} />
          </div>
          {!onboarding ? (
            <>
              <fieldset className={grid}>
                <legend className="mb-2 text-sm font-semibold">Social & reviews</legend>
                {(["facebook", "instagram", "tiktok", "youtube", "x"] as const).map((k) => (
                  <Input key={k} label={k === "x" ? "X (Twitter)" : k[0].toUpperCase() + k.slice(1)} name={`social.${k}`} type="url" placeholder="https://" defaultValue={company.social[k]} error={fieldError(state, `social.${k}`)} />
                ))}
                <Input label="Google Business Profile URL" name="googleBusinessUrl" type="url" defaultValue={company.googleBusinessUrl} error={fieldError(state, "googleBusinessUrl")} />
                <Input label="Google review link" name="googleReviewUrl" type="url" defaultValue={company.googleReviewUrl} error={fieldError(state, "googleReviewUrl")} hint="Used in review invitations ({{reviewUrl}})" wrapperClassName="sm:col-span-2" />
              </fieldset>
              <Textarea label="Service area summary" name="serviceAreaSummary" defaultValue={company.serviceAreaSummary} hint="One or two sentences shown in the website footer" />
              <Input label="Film brands you install" name="filmBrands" defaultValue={company.filmBrands.join(", ")} hint="Comma separated. Only list brands you actually install." />
            </>
          ) : (
            <>
              {(["facebook", "instagram", "tiktok", "youtube", "x"] as const).map((k) => (
                <input key={k} type="hidden" name={`social.${k}`} value={company.social[k]} />
              ))}
              <input type="hidden" name="googleBusinessUrl" value={company.googleBusinessUrl} />
              <input type="hidden" name="googleReviewUrl" value={company.googleReviewUrl} />
              <input type="hidden" name="serviceAreaSummary" value={company.serviceAreaSummary} />
              <input type="hidden" name="filmBrands" value={company.filmBrands.join(", ")} />
            </>
          )}
          <FormFooter onboarding={onboarding} />
        </div>
      )}
    </ActionForm>
  );
}

function ColorField({ name, label, value, onChange, error }: { name: string; label: string; value: string; onChange: (v: string) => void; error?: string }) {
  return (
    <div>
      <Label htmlFor={name}>{label}</Label>
      <div className="flex items-center gap-2">
        <input type="color" aria-label={`${label} picker`} value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : "#000000"} onChange={(e) => onChange(e.target.value.toUpperCase())} className="h-9 w-12 cursor-pointer rounded border border-border-strong bg-surface p-0.5" />
        <input id={name} name={name} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass} maxLength={7} aria-invalid={error ? true : undefined} />
      </div>
      {error ? <p className="mt-1 text-xs font-medium text-danger">{error}</p> : null}
    </div>
  );
}

function contrastInk(hex: string) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return "#0A0A0B";
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x, 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#0A0A0B" : "#FFFFFF";
}

const FONTS = [
  { value: "barlow", label: "Barlow (condensed, automotive)", css: "var(--font-barlow), sans-serif" },
  { value: "oswald", label: "Oswald (bold, tall)", css: "Oswald, var(--font-barlow), sans-serif" },
  { value: "inter", label: "Inter (clean, neutral)", css: "var(--font-inter), sans-serif" },
];

export function BrandingForm({ branding, logoUrl, faviconUrl, media, onboarding }: { branding: Settings["branding"]; logoUrl: string; faviconUrl: string; media: MediaOption[]; onboarding?: Onboard }) {
  const [c, setC] = useState({ primary: branding.primary, secondary: branding.secondary, accent: branding.accent });
  const [font, setFont] = useState<string>(branding.headingFont);
  const [logo, setLogo] = useState(logoUrl);
  const fontCss = FONTS.find((f) => f.value === font)?.css;
  return (
    <ActionForm action={saveBranding} successMessage="Saved." redirectTo={onboarding?.nextHref}>
      {(state) => (
        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <ColorField name="primary" label="Primary" value={c.primary} onChange={(v) => setC({ ...c, primary: v })} error={fieldError(state, "primary")} />
              <ColorField name="secondary" label="Secondary" value={c.secondary} onChange={(v) => setC({ ...c, secondary: v })} error={fieldError(state, "secondary")} />
              <ColorField name="accent" label="Accent" value={c.accent} onChange={(v) => setC({ ...c, accent: v })} error={fieldError(state, "accent")} />
            </div>
            <Select label="Heading font" name="headingFont" value={font} onChange={(e) => setFont(e.target.value)} options={FONTS.map(({ value, label }) => ({ value, label }))} />
            <MediaPicker name="logoUrl" label="Logo" media={media} value={logo} onChange={setLogo} error={fieldError(state, "logoUrl")} />
            <MediaPicker name="faviconUrl" label="Favicon" media={media} defaultValue={faviconUrl} error={fieldError(state, "faviconUrl")} hint="Square image, at least 64×64 px" />
            <FormFooter onboarding={onboarding} />
          </div>
          <div aria-label="Live preview" className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Live preview</p>
            <div className="overflow-hidden rounded-xl border border-border" style={{ background: c.secondary }}>
              <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: `1px solid ${c.accent}33` }}>
                {logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logo} alt="Logo preview" className="h-7 w-auto max-w-[140px] object-contain" />
                ) : (
                  <span className="text-sm font-bold" style={{ color: c.primary }}>
                    LOGO
                  </span>
                )}
                <span className="text-xs" style={{ color: c.accent }}>
                  Services · Quote · Book
                </span>
              </div>
              <div className="space-y-3 px-4 py-5">
                <p className="text-[11px] font-semibold uppercase tracking-widest" style={{ color: c.primary }}>
                  Automotive · Residential
                </p>
                <p className="text-2xl font-bold leading-tight" style={{ color: "#F4F4F5", fontFamily: fontCss }}>
                  Cooler cabins. Sharper lines.
                </p>
                <div className="flex gap-2">
                  <span className="rounded-lg px-3 py-1.5 text-xs font-semibold" style={{ background: c.primary, color: contrastInk(c.primary) }}>
                    Get a quote
                  </span>
                  <span className="rounded-lg border px-3 py-1.5 text-xs font-semibold" style={{ borderColor: c.accent, color: c.accent }}>
                    Book online
                  </span>
                </div>
              </div>
            </div>
            <div className="flex gap-2">
              {[c.primary, c.secondary, c.accent].map((hex, i) => (
                <div key={i} className="flex-1 rounded-lg border border-border p-2 text-center text-[11px]">
                  <div className="mb-1 h-8 rounded" style={{ background: hex }} />
                  {hex}
                </div>
              ))}
            </div>
            {contrastInk(c.primary) === "#FFFFFF" ? <p className="text-xs text-muted">Buttons will use white text on this primary color for contrast.</p> : null}
          </div>
        </div>
      )}
    </ActionForm>
  );
}

export function RegionalForm({ regional }: { regional: Settings["regional"] }) {
  const known = COMMON_TIMEZONES.some((z) => z.value === regional.timezone);
  return (
    <ActionForm action={saveRegional} successMessage="Saved.">
      {(state) => (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Select label="Business time zone" name="timezone" defaultValue={regional.timezone} error={fieldError(state, "timezone")} options={[...(known ? [] : [{ value: regional.timezone, label: regional.timezone }]), ...COMMON_TIMEZONES]} hint="Locations can override this" />
            <Select label="Currency" name="currency" defaultValue={regional.currency} options={["USD", "CAD", "MXN", "EUR", "GBP", "AUD"].map((c) => ({ value: c, label: c }))} hint="Payments and invoices use this currency" />
            <Select label="Locale" name="locale" defaultValue={regional.locale} options={["en-US", "en-CA", "es-US", "fr-CA", "en-GB", "en-AU"].map((c) => ({ value: c, label: c }))} hint="Number and date formatting" />
          </div>
          <FormFooter />
        </div>
      )}
    </ActionForm>
  );
}

export function PricingForm({ pricing, onboarding, depositOnly }: { pricing: Settings["pricing"]; onboarding?: Onboard; depositOnly?: boolean }) {
  const [type, setType] = useState(pricing.depositType);
  return (
    <ActionForm action={savePricing} successMessage="Saved." redirectTo={onboarding?.nextHref}>
      {(state) => (
        <div className="space-y-5">
          <fieldset className="grid gap-4 sm:grid-cols-3">
            <legend className="mb-2 text-sm font-semibold">Deposit</legend>
            <Select label="Deposit type" name="depositType" value={type} onChange={(e) => setType(e.target.value as typeof type)} error={fieldError(state, "depositType")} options={[{ value: "percent", label: "Percentage of total" }, { value: "fixed", label: "Fixed amount" }, { value: "none", label: "No deposit" }]} />
            <Input wrapperClassName={type === "percent" ? "" : "hidden"} label="Deposit (%)" name="depositPercent" inputMode="decimal" defaultValue={pricing.depositType === "percent" ? bpsToPercentInput(pricing.depositValue) : "25"} error={fieldError(state, "depositPercent")} />
            <Input wrapperClassName={type === "fixed" ? "" : "hidden"} label="Deposit ($)" name="depositFixed" inputMode="decimal" defaultValue={pricing.depositType === "fixed" ? centsToInput(pricing.depositValue) : "50.00"} error={fieldError(state, "depositFixed")} />
            <Input label="Minimum deposit ($)" name="depositMinimumCents" inputMode="decimal" defaultValue={centsToInput(pricing.depositMinimumCents)} error={fieldError(state, "depositMinimumCents")} hint="Applies to percentage deposits" />
          </fieldset>
          <div className="space-y-3">
            <Checkbox name="requireDepositToBook" label="Require a deposit to book online" defaultChecked={pricing.requireDepositToBook} hint="Online bookings stay on hold until the deposit is verified" />
            <Checkbox name="allowPayAtShop" label="Allow “pay at the shop” bookings" defaultChecked={pricing.allowPayAtShop} />
          </div>
          {!depositOnly ? (
            <>
              <div className="grid gap-4 sm:grid-cols-3">
                <Input label="Minimum order ($)" name="minimumOrderCents" inputMode="decimal" defaultValue={centsToInput(pricing.minimumOrderCents)} error={fieldError(state, "minimumOrderCents")} />
                <Input label="Quote validity (days)" name="quoteValidityDays" inputMode="numeric" defaultValue={pricing.quoteValidityDays} error={fieldError(state, "quoteValidityDays")} />
              </div>
              <Checkbox name="showPricesPublicly" label="Show prices on the public website" defaultChecked={pricing.showPricesPublicly} hint="When off, the website shows “Get a quote” instead of prices" />
            </>
          ) : (
            <>
              <input type="hidden" name="minimumOrderCents" value={centsToInput(pricing.minimumOrderCents)} />
              <input type="hidden" name="quoteValidityDays" value={pricing.quoteValidityDays} />
              {pricing.showPricesPublicly ? <input type="hidden" name="showPricesPublicly" value="on" /> : null}
            </>
          )}
          <FormFooter onboarding={onboarding} />
        </div>
      )}
    </ActionForm>
  );
}

export function ArchitecturalForm({ a }: { a: Settings["architectural"] }) {
  const money = (name: keyof Settings["architectural"], label: string, hint?: string) => ({ name, label, hint, value: centsToInput(a[name] as number) });
  const pct = (name: keyof Settings["architectural"], label: string, hint?: string) => ({ name, label, hint, value: bpsToPercentInput(a[name] as number) });
  const fields: { title: string; items: { name: string; label: string; hint?: string; value: string | number }[] }[] = [
    {
      title: "Labor",
      items: [
        money("laborRateCents", "Labor rate ($/hour)"),
        { name: "minutesPerSqft", label: "Install minutes per sq ft", value: a.minutesPerSqft },
        { name: "removalMinutesPerSqft", label: "Removal minutes per sq ft", value: a.removalMinutesPerSqft },
      ],
    },
    {
      title: "Material & margin",
      items: [
        pct("wasteBps", "Waste (%)", "Extra film for trimming and mistakes"),
        { name: "trimAllowanceIn", label: "Trim allowance (inches per edge)", value: a.trimAllowanceIn },
        money("removalMaterialPerSqftCents", "Removal material ($/sq ft)"),
        pct("overheadBps", "Overhead (%)"),
        pct("marginBps", "Target margin (%)", "Maximum 80%"),
        money("minimumProjectCents", "Minimum project ($)"),
      ],
    },
    {
      title: "Travel & access",
      items: [money("travelPerMileCents", "Travel ($/mile)"), money("ladderFeeCents", "Ladder fee ($)"), money("liftDayCents", "Lift rental ($/day)"), money("scaffoldDayCents", "Scaffold ($/day)")],
    },
  ];
  return (
    <ActionForm action={saveArchitectural} successMessage="Saved.">
      {(state) => (
        <div className="space-y-5">
          {fields.map((g) => (
            <fieldset key={g.title} className="grid gap-4 sm:grid-cols-3">
              <legend className="mb-2 text-sm font-semibold">{g.title}</legend>
              {g.items.map((f) => (
                <Input key={f.name} label={f.label} name={f.name} inputMode="decimal" defaultValue={f.value} hint={f.hint} error={fieldError(state, f.name)} />
              ))}
            </fieldset>
          ))}
          <FormFooter />
        </div>
      )}
    </ActionForm>
  );
}

export function PolicyTextForm({ field, label, value, rows = 6, hint, onboarding }: { field: string; label: string; value: string; rows?: number; hint?: string; onboarding?: Onboard }) {
  return (
    <ActionForm action={savePolicyText} successMessage="Saved." redirectTo={onboarding?.nextHref}>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="field" value={field} />
          <Textarea label={label} name="value" rows={rows} defaultValue={value} hint={hint} error={fieldError(state, "value")} />
          <FormFooter onboarding={onboarding} />
        </div>
      )}
    </ActionForm>
  );
}

const POLICY_FIELDS: { key: keyof Settings["policies"]; label: string }[] = [
  { key: "cancellationPolicy", label: "Cancellation policy" },
  { key: "refundPolicy", label: "Refund policy" },
  { key: "warrantyPolicy", label: "Warranty policy" },
  { key: "estimateTerms", label: "Estimate terms" },
  { key: "bookingTerms", label: "Booking terms" },
  { key: "privacyPolicy", label: "Privacy policy" },
  { key: "termsOfService", label: "Terms of service" },
  { key: "accessibilityStatement", label: "Accessibility statement" },
  { key: "aftercare", label: "Aftercare instructions" },
];

export function PoliciesForm({ policies }: { policies: Settings["policies"] }) {
  return (
    <ActionForm action={savePolicies} successMessage="Saved.">
      {(state) => (
        <div className="space-y-4">
          {POLICY_FIELDS.map((f) => (
            <Textarea key={f.key} label={f.label} name={f.key} rows={5} defaultValue={String(policies[f.key] ?? "")} error={fieldError(state, f.key)} />
          ))}
          <FormFooter label="Save policies" />
        </div>
      )}
    </ActionForm>
  );
}

export function LegalReviewForm({ onboarding }: { onboarding?: Onboard }) {
  return (
    <ActionForm action={markLegalReviewed} successMessage="Recorded." redirectTo={onboarding?.nextHref}>
      {(state) => (
        <div className="space-y-3">
          <Input label="Reviewer name & firm" name="reviewer" required placeholder="e.g. Jane Smith, Smith Law PLLC" error={fieldError(state, "reviewer")} />
          <Checkbox name="confirm" label="A qualified professional reviewed and approved the current texts" />
          {fieldError(state, "confirm") ? <p className="text-xs font-medium text-danger">{fieldError(state, "confirm")}</p> : null}
          <FormFooter label="Mark legal review complete" onboarding={onboarding} />
        </div>
      )}
    </ActionForm>
  );
}

export function CancellationForm({ hours }: { hours: number }) {
  return (
    <ActionForm action={saveCancellationHours} successMessage="Saved.">
      {(state) => (
        <div className="flex flex-wrap items-end gap-3">
          <Input label="Free cancellation window (hours before)" name="cancellationHours" inputMode="numeric" defaultValue={hours} error={fieldError(state, "cancellationHours")} wrapperClassName="w-64" />
          <SubmitButton pendingLabel="Saving…">Save</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function SequenceForm({ seq }: { seq: { key: string; label: string; prefix: string; nextValue: number } }) {
  return (
    <ActionForm action={saveSequence} successMessage="Saved.">
      {(state) => (
        <div className="grid items-end gap-3 sm:grid-cols-[1fr_120px_160px_auto]">
          <input type="hidden" name="key" value={seq.key} />
          <div className="text-sm">
            <p className="font-medium">{seq.label}</p>
            <p className="text-xs text-muted">
              Next: <span className="font-mono">{seq.prefix}{seq.nextValue}</span>
            </p>
          </div>
          <Input aria-label={`${seq.label} prefix`} name="prefix" defaultValue={seq.prefix} error={fieldError(state, "prefix")} />
          <Input aria-label={`${seq.label} next number`} name="nextValue" inputMode="numeric" defaultValue={seq.nextValue} min={seq.nextValue} error={fieldError(state, "nextValue")} />
          <SubmitButton size="sm" variant="outline">
            Save
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function FilmWarrantyForm({ film }: { film: { id: string; name: string; warrantyLabel: string | null; warrantyMonths: number | null; warrantyTerms: string | null } }) {
  return (
    <ActionForm action={saveFilmWarranty} successMessage="Saved.">
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="id" value={film.id} />
          <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
            <Input label="Warranty label" name="warrantyLabel" defaultValue={film.warrantyLabel ?? ""} placeholder="e.g. Limited lifetime warranty" error={fieldError(state, "warrantyLabel")} />
            <Input label="Months" name="warrantyMonths" inputMode="numeric" defaultValue={film.warrantyMonths ?? ""} hint="Blank = lifetime" error={fieldError(state, "warrantyMonths")} />
          </div>
          <Textarea label="Terms" name="warrantyTerms" rows={3} defaultValue={film.warrantyTerms ?? ""} hint="Copy the manufacturer's terms exactly — do not paraphrase coverage" />
          <SubmitButton size="sm" variant="outline">
            Save warranty
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function NotificationsForm({ n, reviews, roles }: { n: Settings["notifications"]; reviews: Settings["reviews"]; roles: { key: string; name: string }[] }) {
  return (
    <ActionForm action={saveNotifications} successMessage="Saved.">
      {(state) => (
        <div className="space-y-6">
          <fieldset className="space-y-3">
            <legend className="mb-1 text-sm font-semibold">Appointment reminders</legend>
            <Input label="Send reminders (hours before)" name="reminderHoursBefore" defaultValue={n.reminderHoursBefore.join(", ")} hint="Comma separated, e.g. 24, 2. Uses the “Appointment reminders” automation." error={fieldError(state, "reminderHoursBefore")} wrapperClassName="max-w-sm" />
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">Who is notified about new leads</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {roles.map((r) => (
                <Checkbox key={r.key} name="newLeadRoles[]" value={r.key} label={r.name} defaultChecked={n.newLeadRoles.includes(r.key)} />
              ))}
            </div>
            {fieldError(state, "newLeadRoles") ? <p className="mt-1 text-xs font-medium text-danger">{fieldError(state, "newLeadRoles")}</p> : null}
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">Who is notified about low stock</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {roles.map((r) => (
                <Checkbox key={r.key} name="lowStockRoles[]" value={r.key} label={r.name} defaultChecked={n.lowStockRoles.includes(r.key)} />
              ))}
            </div>
          </fieldset>
          <fieldset className="grid gap-4 sm:grid-cols-3">
            <legend className="mb-2 text-sm font-semibold">Quiet hours (customer texts)</legend>
            <Input label="Start" name="quietHoursStart" type="time" defaultValue={n.quietHoursStart} error={fieldError(state, "quietHoursStart")} />
            <Input label="End" name="quietHoursEnd" type="time" defaultValue={n.quietHoursEnd} error={fieldError(state, "quietHoursEnd")} />
          </fieldset>
          <fieldset className="grid gap-4 sm:grid-cols-3">
            <legend className="mb-2 text-sm font-semibold">Review invitations</legend>
            <Input label="Send after delivery (hours)" name="inviteDelayHours" inputMode="numeric" defaultValue={reviews.inviteDelayHours} error={fieldError(state, "inviteDelayHours")} />
            <Select label="Channel" name="inviteChannel" defaultValue={reviews.inviteChannel} options={[{ value: "sms", label: "Text message" }, { value: "email", label: "Email" }]} />
          </fieldset>
          <p className="text-xs text-muted">Every eligible customer receives the same review invitation regardless of their feedback (no review gating).</p>
          <FormFooter />
        </div>
      )}
    </ActionForm>
  );
}

export function MarketingPrefsForm({ prefs }: { prefs: MarketingPrefs }) {
  return (
    <ActionForm action={saveMarketingPreferences} successMessage="Saved.">
      {(state) => (
        <div className="space-y-5">
          <Checkbox name="enforceQuietHours" label="Block campaign sends during quiet hours" defaultChecked={prefs.enforceQuietHours} hint="“Send now” is refused and scheduled sends wait until quiet hours end (business time zone)." />
          <div className="grid gap-4 sm:grid-cols-3">
            <Input label="Quiet hours start" name="quietHoursStart" type="time" defaultValue={prefs.quietHoursStart} error={fieldError(state, "quietHoursStart")} />
            <Input label="Quiet hours end" name="quietHoursEnd" type="time" defaultValue={prefs.quietHoursEnd} error={fieldError(state, "quietHoursEnd")} />
          </div>
          <Checkbox name="requireApprovalNote" label="Require an approval note" defaultChecked={prefs.requireApprovalNote} hint="Approvers must write a short note; it is stored in the audit log." />
          <Textarea label="Guidance shown to approvers" name="approvalGuidance" rows={3} defaultValue={prefs.approvalGuidance} error={fieldError(state, "approvalGuidance")} />
          <FormFooter />
        </div>
      )}
    </ActionForm>
  );
}

export function AiForm({ ai }: { ai: Settings["ai"] }) {
  return (
    <ActionForm action={saveAi} successMessage="Saved.">
      {(state) => (
        <div className="space-y-4">
          <Checkbox name="internalEnabled" label="Staff assistant" hint="Answers questions about your own data, respecting each user's permissions" defaultChecked={ai.internalEnabled} />
          <Checkbox name="publicEnabled" label="Website assistant" hint="Answers from published FAQs and routes visitors to quotes — never invents prices or legal limits" defaultChecked={ai.publicEnabled} />
          <Input label="Monthly AI budget ($)" name="monthlyBudgetCents" inputMode="decimal" defaultValue={centsToInput(ai.monthlyBudgetCents)} error={fieldError(state, "monthlyBudgetCents")} hint="When reached, answers fall back to rules-based replies" wrapperClassName="max-w-xs" />
          <FormFooter />
        </div>
      )}
    </ActionForm>
  );
}

export function AnalyticsForm({ a }: { a: Settings["analytics"] }) {
  return (
    <ActionForm action={saveAnalytics} successMessage="Saved.">
      {(state) => (
        <div className="space-y-4">
          <div className={grid}>
            <Input label="GA4 measurement ID" name="gaMeasurementId" placeholder="G-XXXXXXX" defaultValue={a.gaMeasurementId} error={fieldError(state, "gaMeasurementId")} />
            <Input label="Google Tag Manager ID" name="gtmId" placeholder="GTM-XXXXXX" defaultValue={a.gtmId} error={fieldError(state, "gtmId")} />
            <Input label="Meta Pixel ID" name="metaPixelId" defaultValue={a.metaPixelId} error={fieldError(state, "metaPixelId")} />
            <Input label="Google Ads conversion ID" name="googleAdsConversionId" placeholder="AW-123456789" defaultValue={a.googleAdsConversionId} error={fieldError(state, "googleAdsConversionId")} />
            <Input label="Search Console verification token" name="searchConsoleVerification" defaultValue={a.searchConsoleVerification} wrapperClassName="sm:col-span-2" />
          </div>
          <Checkbox name="requireConsent" label="Require visitor consent before loading analytics" defaultChecked={a.requireConsent} hint="Recommended. Tags load only after the visitor accepts the cookie banner." />
          <FormFooter />
        </div>
      )}
    </ActionForm>
  );
}

export function DangerNote({ children }: { children: React.ReactNode }) {
  return <Alert tone="warning">{children}</Alert>;
}
