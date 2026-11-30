"use client";

import { useState } from "react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/field";
import { Alert, Badge } from "@/components/ui/primitives";
import { COVERAGE, FILM_TECHNOLOGY_LABELS } from "@/lib/catalog/coverage";
import type { discounts, filmManufacturers, filmProducts, packages, services, vehicleClasses, vehicleClassOverrides } from "@/lib/db/schema";
import {
  saveClassOverride,
  saveDiscount,
  saveFilm,
  saveManufacturer,
  savePackage,
  savePriceGrid,
  saveService,
  saveServiceCategory,
  saveServiceToggles,
  saveVehicleClass,
} from "@/app/admin/settings/catalog-actions";
import { FormFooter, type Onboard } from "./form-footer";
import { bpsToPercentInput, centsToInput } from "./format";

type Service = typeof services.$inferSelect;
type Film = typeof filmProducts.$inferSelect;
type Manufacturer = typeof filmManufacturers.$inferSelect;
type VClass = typeof vehicleClasses.$inferSelect;
type Override = typeof vehicleClassOverrides.$inferSelect;
type Pkg = typeof packages.$inferSelect;
type Discount = typeof discounts.$inferSelect;

const PRICING_MODES = [
  { value: "automotive", label: "Automotive (coverage price grid)" },
  { value: "architectural", label: "Residential / commercial (measured)" },
  { value: "flat", label: "Flat price" },
  { value: "quote", label: "Quote only (no online price)" },
];

/* ─────────────────────────────── Services ─────────────────────────────── */

export function ServiceForm({ service, categories, nextPosition }: { service?: Service; categories: { id: string; name: string }[]; nextPosition?: number }) {
  const [mode, setMode] = useState<string>(service?.pricingMode ?? "quote");
  return (
    <ActionForm action={saveService} successMessage="Saved." resetOnSuccess={!service}>
      {(state) => (
        <div className="space-y-4">
          {service ? <input type="hidden" name="id" value={service.id} /> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Name" name="name" required defaultValue={service?.name ?? ""} error={fieldError(state, "name")} />
            <Input label="URL slug" name="slug" defaultValue={service?.slug ?? ""} hint="Matches a website page with the same slug" error={fieldError(state, "slug")} />
            <Select label="Category" name="categoryId" defaultValue={service?.categoryId ?? categories[0]?.id} options={categories.map((c) => ({ value: c.id, label: c.name }))} error={fieldError(state, "categoryId")} />
            <Select label="Pricing mode" name="pricingMode" value={mode} onChange={(e) => setMode(e.target.value)} options={PRICING_MODES} />
            <Input label="Flat price ($)" name="flatPrice" inputMode="decimal" defaultValue={centsToInput(service?.flatPriceCents ?? 0)} disabled={mode !== "flat"} error={fieldError(state, "flatPrice")} hint={mode !== "flat" ? "Only for flat-priced services" : undefined} />
            <Input label="Typical duration (min)" name="durationMin" inputMode="numeric" defaultValue={service?.durationMin ?? 60} error={fieldError(state, "durationMin")} />
            <Input label="Required installer skill" name="requiredSkill" defaultValue={service?.requiredSkill ?? ""} hint="e.g. automotive, windshield, architectural" />
            <Input label="Display order" name="position" inputMode="numeric" defaultValue={service?.position ?? nextPosition ?? 0} error={fieldError(state, "position")} />
          </div>
          <Input label="Short description" name="shortDescription" defaultValue={service?.shortDescription ?? ""} />
          <Textarea label="Long description" name="description" rows={3} defaultValue={service?.description ?? ""} />
          <div className="grid gap-2 sm:grid-cols-3">
            <Checkbox name="isEnabled" label="Offered" defaultChecked={service?.isEnabled ?? true} />
            <Checkbox name="showOnWebsite" label="Show on website" defaultChecked={service?.showOnWebsite ?? true} />
            <Checkbox name="taxable" label="Taxable" defaultChecked={service?.taxable ?? true} />
          </div>
          {mode !== "flat" ? <input type="hidden" name="flatPrice" value="0" /> : null}
          <SubmitButton pendingLabel="Saving…">{service ? "Save service" : "Add service"}</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function ServiceTogglesForm({ groups, onboarding, disabled }: { groups: { name: string; services: Service[] }[]; onboarding?: Onboard; disabled?: boolean }) {
  return (
    <ActionForm action={saveServiceToggles} successMessage="Saved." redirectTo={onboarding?.nextHref}>
      <div className="space-y-5">
        {groups.map((g) => (
          <fieldset key={g.name}>
            <legend className="mb-2 text-sm font-semibold">{g.name}</legend>
            <div className="divide-y divide-border rounded-lg border border-border">
              {g.services.map((s) => (
                <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2">
                  <input type="hidden" name="ids[]" value={s.id} />
                  <span className="min-w-0 text-sm">
                    <span className="font-medium">{s.name}</span>
                    {s.shortDescription ? <span className="block truncate text-xs text-muted">{s.shortDescription}</span> : null}
                  </span>
                  <span className="flex gap-4">
                    <Checkbox name={`enabled_${s.id}`} label="Offered" defaultChecked={s.isEnabled} disabled={disabled} />
                    <Checkbox name={`web_${s.id}`} label="On website" defaultChecked={s.showOnWebsite} disabled={disabled} />
                  </span>
                </div>
              ))}
            </div>
          </fieldset>
        ))}
        {!disabled ? <FormFooter onboarding={onboarding} label="Save availability" /> : null}
      </div>
    </ActionForm>
  );
}

export function CategoryForm({ category }: { category?: { id: string; name: string; position: number; isEnabled: boolean } }) {
  return (
    <ActionForm action={saveServiceCategory} successMessage="Saved." resetOnSuccess={!category}>
      {(state) => (
        <div className="space-y-3">
          {category ? <input type="hidden" name="id" value={category.id} /> : null}
          <Input label="Category name" name="name" required defaultValue={category?.name ?? ""} error={fieldError(state, "name")} />
          <Input label="Order" name="position" inputMode="numeric" defaultValue={category?.position ?? 0} />
          <Checkbox name="isEnabled" label="Enabled" defaultChecked={category?.isEnabled ?? true} />
          <SubmitButton size="sm">Save category</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

/* ─────────────────────────────── Films ─────────────────────────────── */

export function FilmForm({ film, manufacturers, onboarding }: { film?: Film; manufacturers: Manufacturer[]; onboarding?: Onboard }) {
  const [source, setSource] = useState(film?.specSource ?? "");
  const [verified, setVerified] = useState(film?.specVerified ?? false);
  const spec = (k: keyof NonNullable<Film["specs"]>) => (film?.specs?.[k] ?? "") as string | number;
  return (
    <ActionForm action={saveFilm} successMessage="Saved." resetOnSuccess={!film} redirectTo={onboarding?.nextHref}>
      {(state) => (
        <div className="space-y-5">
          {film ? <input type="hidden" name="id" value={film.id} /> : null}
          <div className="grid gap-4 sm:grid-cols-3">
            <Select label="Manufacturer" name="manufacturerId" defaultValue={film?.manufacturerId ?? ""} placeholder="—" options={manufacturers.map((m) => ({ value: m.id, label: m.name }))} error={fieldError(state, "manufacturerId")} />
            <Input label="Brand" name="brand" defaultValue={film?.brand ?? ""} />
            <Input label="Series" name="series" defaultValue={film?.series ?? ""} />
            <Input label="Product name" name="name" required defaultValue={film?.name ?? ""} error={fieldError(state, "name")} wrapperClassName="sm:col-span-2" />
            <Input label="SKU" name="sku" defaultValue={film?.sku ?? ""} />
            <Select label="Technology" name="technology" defaultValue={film?.technology ?? "ceramic"} options={Object.entries(FILM_TECHNOLOGY_LABELS).map(([value, label]) => ({ value, label }))} />
            <Select label="Application" name="application" defaultValue={film?.application ?? "automotive"} options={[{ value: "automotive", label: "Automotive" }, { value: "architectural", label: "Residential / commercial" }, { value: "both", label: "Both" }]} />
            <Select label="Tier" name="tier" defaultValue={film?.tier ?? ""} options={[{ value: "", label: "—" }, { value: "good", label: "Good" }, { value: "better", label: "Better" }, { value: "best", label: "Best" }]} />
          </div>
          <fieldset className="grid gap-4 sm:grid-cols-3">
            <legend className="mb-2 text-sm font-semibold">Shades & rolls</legend>
            <Input label="VLT options (%)" name="vltOptions" defaultValue={film?.vltOptions.join(", ") ?? ""} placeholder="5, 15, 20, 35, 50" error={fieldError(state, "vltOptions")} />
            <Input label="Roll widths (in)" name="rollWidthsIn" defaultValue={film?.rollWidthsIn.join(", ") ?? ""} placeholder="40, 60" error={fieldError(state, "rollWidthsIn")} />
            <Input label="Roll length (ft)" name="rollLengthFt" inputMode="numeric" defaultValue={film?.rollLengthFt ?? ""} error={fieldError(state, "rollLengthFt")} />
            <Input label="Barcode" name="barcode" defaultValue={film?.barcode ?? ""} />
          </fieldset>
          <fieldset className="grid gap-4 sm:grid-cols-3">
            <legend className="mb-2 text-sm font-semibold">Cost & price</legend>
            <Input label="Cost per linear ft ($)" name="costPerLinearFt" inputMode="decimal" defaultValue={centsToInput(film?.costPerLinearFtCents ?? 0)} error={fieldError(state, "costPerLinearFt")} />
            <Input label="Automotive upgrade (%)" name="priceAdjust" inputMode="decimal" defaultValue={bpsToPercentInput(film?.priceAdjustBps ?? 0)} hint="Added to coverage prices, e.g. 40" error={fieldError(state, "priceAdjust")} />
            <Input label="Flat-glass price ($/sq ft)" name="pricePerSqft" inputMode="decimal" defaultValue={centsToInput(film?.pricePerSqftCents ?? 0)} error={fieldError(state, "pricePerSqft")} />
          </fieldset>
          <fieldset className="grid gap-4 sm:grid-cols-3">
            <legend className="mb-2 text-sm font-semibold">Warranty</legend>
            <Input label="Warranty label" name="warrantyLabel" defaultValue={film?.warrantyLabel ?? ""} wrapperClassName="sm:col-span-2" />
            <Input label="Months" name="warrantyMonths" inputMode="numeric" defaultValue={film?.warrantyMonths ?? ""} hint="Blank = lifetime" error={fieldError(state, "warrantyMonths")} />
            <Textarea label="Warranty terms" name="warrantyTerms" rows={2} defaultValue={film?.warrantyTerms ?? ""} wrapperClassName="sm:col-span-3" />
          </fieldset>
          <fieldset className="space-y-3 rounded-lg border border-border p-4">
            <legend className="px-1 text-sm font-semibold">Performance specs</legend>
            <Alert tone="info">Unverified specs never appear on the website, quotes or comparisons. Copy numbers exactly from the manufacturer&apos;s spec sheet for this exact product and shade, and link the source.</Alert>
            <div className="grid gap-3 sm:grid-cols-5">
              <Input label="UV rejection %" name="uvRejectionPct" inputMode="decimal" defaultValue={spec("uvRejectionPct")} error={fieldError(state, "uvRejectionPct")} />
              <Input label="IR rejection %" name="irRejectionPct" inputMode="decimal" defaultValue={spec("irRejectionPct")} error={fieldError(state, "irRejectionPct")} />
              <Input label="TSER %" name="tserPct" inputMode="decimal" defaultValue={spec("tserPct")} error={fieldError(state, "tserPct")} />
              <Input label="Glare reduction %" name="glareReductionPct" inputMode="decimal" defaultValue={spec("glareReductionPct")} error={fieldError(state, "glareReductionPct")} />
              <Input label="VLR %" name="vlrPct" inputMode="decimal" defaultValue={spec("vlrPct")} error={fieldError(state, "vlrPct")} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="Spec source URL" name="specSource" type="url" value={source} onChange={(e) => { setSource(e.target.value); if (!e.target.value) setVerified(false); }} placeholder="https://manufacturer.example/spec-sheet.pdf" error={fieldError(state, "specSource")} />
              <Input label="Spec sheet URL (download)" name="specSheetUrl" type="url" defaultValue={film?.specSheetUrl ?? ""} error={fieldError(state, "specSheetUrl")} />
            </div>
            <label className={`flex items-start gap-2.5 text-sm ${!source ? "opacity-60" : ""}`}>
              <input type="checkbox" name="specVerified" checked={verified} disabled={!source} onChange={(e) => setVerified(e.target.checked)} className="mt-0.5 size-4 accent-[var(--brand)]" />
              <span>
                <span className="font-medium">Specs verified against the source</span>
                <span className="block text-xs text-muted">{source ? "Only check this after comparing every number to the source." : "Add a source URL to enable verification."}</span>
              </span>
            </label>
            {fieldError(state, "specVerified") ? <p className="text-xs font-medium text-danger">{fieldError(state, "specVerified")}</p> : null}
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <Textarea label="Description" name="description" rows={2} defaultValue={film?.description ?? ""} />
            <Textarea label="Install notes (staff only)" name="installNotes" rows={2} defaultValue={film?.installNotes ?? ""} />
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <Input label="Display order" name="position" inputMode="numeric" defaultValue={film?.position ?? 0} wrapperClassName="w-32" />
            <Checkbox name="isActive" label="Active (available in quotes)" defaultChecked={film?.isActive ?? true} className="mt-5" />
          </div>
          <FormFooter onboarding={onboarding} label={film ? "Save film" : "Add film"} />
        </div>
      )}
    </ActionForm>
  );
}

export function ManufacturerForm({ m }: { m?: Manufacturer }) {
  return (
    <ActionForm action={saveManufacturer} successMessage="Saved." resetOnSuccess={!m}>
      {(state) => (
        <div className="space-y-3">
          {m ? <input type="hidden" name="id" value={m.id} /> : null}
          <Input label="Manufacturer name" name="name" required defaultValue={m?.name ?? ""} error={fieldError(state, "name")} />
          <Input label="Website" name="website" type="url" defaultValue={m?.website ?? ""} error={fieldError(state, "website")} />
          <Checkbox name="isVerifiedPartner" label="Verified dealer/partner relationship" hint="Only check if you hold a current written dealer agreement" defaultChecked={m?.isVerifiedPartner ?? false} />
          <Textarea label="Notes" name="notes" rows={2} defaultValue={m?.notes ?? ""} />
          <SubmitButton size="sm">{m ? "Save manufacturer" : "Add manufacturer"}</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

/* ─────────────────────────────── Vehicle classes & pricing ─────────────────────────────── */

export function ClassForm({ cls, nextPosition }: { cls?: VClass; nextPosition?: number }) {
  return (
    <ActionForm action={saveVehicleClass} successMessage="Saved." resetOnSuccess={!cls}>
      {(state) => (
        <div className="space-y-3">
          {cls ? <input type="hidden" name="id" value={cls.id} /> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Name" name="name" required defaultValue={cls?.name ?? ""} error={fieldError(state, "name")} />
            <Input label="Key" name="key" defaultValue={cls?.key ?? ""} hint="Used by VIN body-style matching (sedan, suv, truck…)" error={fieldError(state, "key")} />
            <Input label="Complexity surcharge ($)" name="complexitySurcharge" inputMode="decimal" defaultValue={centsToInput(cls?.complexitySurchargeCents ?? 0)} error={fieldError(state, "complexitySurcharge")} />
            <Input label="Duration multiplier (%)" name="durationMultiplierPct" inputMode="numeric" defaultValue={cls?.durationMultiplierPct ?? 100} hint="100 = standard time" error={fieldError(state, "durationMultiplierPct")} />
            <Input label="Order" name="position" inputMode="numeric" defaultValue={cls?.position ?? nextPosition ?? 0} />
          </div>
          <Textarea label="Description" name="description" rows={2} defaultValue={cls?.description ?? ""} />
          <Checkbox name="requiresManualReview" label="Requires manual review" hint="Quotes show “we'll confirm your price” instead of an instant total" defaultChecked={cls?.requiresManualReview ?? false} />
          <SubmitButton size="sm">{cls ? "Save class" : "Add class"}</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

type GridCell = { priceCents: number; removalPriceCents: number; laborMinutes: number } | undefined;

export function PriceGridForm({ classId, locationId, current, defaults, disabled, onboarding }: { classId: string; locationId: string | null; current: Record<string, GridCell>; defaults: Record<string, GridCell>; disabled?: boolean; onboarding?: Onboard }) {
  const [on, setOn] = useState<Record<string, boolean>>(Object.fromEntries(COVERAGE.map((c) => [c.key, Boolean(current[c.key])])));
  const isOverride = Boolean(locationId);
  return (
    <ActionForm action={savePriceGrid} successMessage="Saved." redirectTo={onboarding?.nextHref}>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="vehicleClassId" value={classId} />
          <input type="hidden" name="locationId" value={locationId ?? ""} />
          <div className="overflow-x-auto rounded-lg border border-border scroll-thin">
            <table className="w-full min-w-[680px] text-sm">
              <thead className="bg-surface-2 text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">{isOverride ? "Override" : "Offered"}</th>
                  <th className="px-3 py-2 text-left font-medium">Window area</th>
                  <th className="px-3 py-2 text-left font-medium">Price ($)</th>
                  <th className="px-3 py-2 text-left font-medium">Removal ($)</th>
                  <th className="px-3 py-2 text-left font-medium">Labor (min)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {COVERAGE.map((c) => {
                  const cur = current[c.key] ?? defaults[c.key];
                  const err = fieldError(state, `price_${c.key}`) ?? fieldError(state, `removal_${c.key}`) ?? fieldError(state, `labor_${c.key}`);
                  const inactive = !on[c.key];
                  return (
                    <tr key={c.key} className={inactive ? "bg-surface-2/50" : undefined}>
                      <td className="px-3 py-1.5">
                        <input type="checkbox" name={`on_${c.key}`} aria-label={`${isOverride ? "Override" : "Offer"} ${c.label}`} checked={on[c.key]} disabled={disabled} onChange={(e) => setOn({ ...on, [c.key]: e.target.checked })} className="size-4 accent-[var(--brand)]" />
                      </td>
                      <th scope="row" className="px-3 py-1.5 text-left font-medium">
                        {c.label}
                        {isOverride && inactive && defaults[c.key] ? <span className="block text-xs font-normal text-muted">Uses default</span> : null}
                        {err ? <span className="block text-xs font-medium text-danger">{err}</span> : null}
                      </th>
                      <td className="px-3 py-1.5">
                        <input name={`price_${c.key}`} inputMode="decimal" aria-label={`${c.label} price`} defaultValue={centsToInput(cur?.priceCents ?? 0)} disabled={disabled} className="h-8 w-28 rounded-md border border-border-strong bg-surface px-2 text-sm tabular" />
                      </td>
                      <td className="px-3 py-1.5">
                        <input name={`removal_${c.key}`} inputMode="decimal" aria-label={`${c.label} removal price`} defaultValue={centsToInput(cur?.removalPriceCents ?? 0)} disabled={disabled} className="h-8 w-28 rounded-md border border-border-strong bg-surface px-2 text-sm tabular" />
                      </td>
                      <td className="px-3 py-1.5">
                        <input name={`labor_${c.key}`} inputMode="numeric" aria-label={`${c.label} labor minutes`} defaultValue={cur?.laborMinutes ?? 30} disabled={disabled} className="h-8 w-20 rounded-md border border-border-strong bg-surface px-2 text-sm tabular" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted">{isOverride ? "Ticked rows replace the all-locations price at this location; unticked rows fall back to the default." : "Unticked areas are not offered for this class. Prices exclude film upgrades (set per film) and tax."}</p>
          {!disabled ? <FormFooter onboarding={onboarding} label="Save prices" /> : null}
        </div>
      )}
    </ActionForm>
  );
}

export function OverrideForm({ classes, override }: { classes: { id: string; name: string }[]; override?: Override }) {
  return (
    <ActionForm action={saveClassOverride} successMessage="Saved." resetOnSuccess={!override}>
      {(state) => (
        <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
          {override ? <input type="hidden" name="id" value={override.id} /> : null}
          <Input label="Make" name="make" required defaultValue={override?.make ?? ""} placeholder="Tesla" error={fieldError(state, "make")} />
          <Input label="Model" name="model" required defaultValue={override?.model ?? ""} placeholder="Model Y" error={fieldError(state, "model")} />
          <Select label="Priced as" name="vehicleClassId" defaultValue={override?.vehicleClassId ?? classes[0]?.id} options={classes.map((c) => ({ value: c.id, label: c.name }))} error={fieldError(state, "vehicleClassId")} />
          <SubmitButton size="md" variant="outline">
            {override ? "Save" : "Add override"}
          </SubmitButton>
          <Input label="Note" name="note" defaultValue={override?.note ?? ""} wrapperClassName="sm:col-span-4" />
        </div>
      )}
    </ActionForm>
  );
}

export function PackageForm({ pkg, nextPosition, onboarding }: { pkg?: Pkg; nextPosition?: number; onboarding?: Onboard }) {
  return (
    <ActionForm action={savePackage} successMessage="Saved." resetOnSuccess={!pkg} redirectTo={onboarding?.nextHref}>
      {(state) => (
        <div className="space-y-3">
          {pkg ? <input type="hidden" name="id" value={pkg.id} /> : null}
          <div className="grid gap-3 sm:grid-cols-3">
            <Input label="Package name" name="name" required defaultValue={pkg?.name ?? ""} error={fieldError(state, "name")} wrapperClassName="sm:col-span-2" />
            <Input label="Package discount ($)" name="discount" inputMode="decimal" defaultValue={centsToInput(pkg?.discountCents ?? 0)} error={fieldError(state, "discount")} />
          </div>
          <Textarea label="Description" name="description" rows={2} defaultValue={pkg?.description ?? ""} />
          <fieldset>
            <legend className="mb-1 text-sm font-medium">Window areas</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {COVERAGE.map((c) => (
                <Checkbox key={c.key} name="coverageKeys[]" value={c.key} label={c.label} defaultChecked={pkg?.coverageKeys.includes(c.key)} />
              ))}
            </div>
            {fieldError(state, "coverageKeys") ? <p className="mt-1 text-xs font-medium text-danger">{fieldError(state, "coverageKeys")}</p> : null}
          </fieldset>
          <div className="flex flex-wrap items-center gap-4">
            <Input label="Order" name="position" inputMode="numeric" defaultValue={pkg?.position ?? nextPosition ?? 0} wrapperClassName="w-24" />
            <Checkbox name="isFeatured" label="Featured on website" defaultChecked={pkg?.isFeatured ?? false} className="mt-5" />
            <Checkbox name="isActive" label="Active" defaultChecked={pkg?.isActive ?? true} className="mt-5" />
          </div>
          <FormFooter onboarding={onboarding} label={pkg ? "Save package" : "Add package"} />
        </div>
      )}
    </ActionForm>
  );
}

function dateOnly(d: Date | null) {
  return d ? d.toISOString().slice(0, 10) : "";
}

export function DiscountForm({ d }: { d?: Discount }) {
  const [kind, setKind] = useState<string>(d?.kind ?? "percent");
  return (
    <ActionForm action={saveDiscount} successMessage="Saved." resetOnSuccess={!d}>
      {(state) => (
        <div className="space-y-3">
          {d ? <input type="hidden" name="id" value={d.id} /> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Code" name="code" required defaultValue={d?.code ?? ""} className="uppercase" error={fieldError(state, "code")} />
            <Input label="Internal name" name="name" required defaultValue={d?.name ?? ""} error={fieldError(state, "name")} />
            <Select label="Type" name="kind" value={kind} onChange={(e) => setKind(e.target.value)} options={[{ value: "percent", label: "Percent off" }, { value: "fixed", label: "Fixed amount off" }]} />
            {kind === "percent" ? (
              <Input label="Percent off (%)" name="percent" inputMode="decimal" defaultValue={d?.kind === "percent" ? bpsToPercentInput(d.value) : ""} error={fieldError(state, "percent")} />
            ) : (
              <Input label="Amount off ($)" name="amount" inputMode="decimal" defaultValue={d?.kind === "fixed" ? centsToInput(d.value) : ""} error={fieldError(state, "amount")} />
            )}
            <Input label="Minimum subtotal ($)" name="minSubtotal" inputMode="decimal" defaultValue={centsToInput(d?.minSubtotalCents ?? 0)} error={fieldError(state, "minSubtotal")} />
            <Input label="Max redemptions" name="maxRedemptions" inputMode="numeric" defaultValue={d?.maxRedemptions ?? ""} hint="Blank = unlimited" error={fieldError(state, "maxRedemptions")} />
            <Input label="Starts" name="startsOn" type="date" defaultValue={dateOnly(d?.startsAt ?? null)} error={fieldError(state, "startsOn")} />
            <Input label="Ends" name="endsOn" type="date" defaultValue={dateOnly(d?.endsAt ?? null)} error={fieldError(state, "endsOn")} />
          </div>
          {kind === "percent" ? <input type="hidden" name="amount" value="0" /> : <input type="hidden" name="percent" value="" />}
          <Checkbox name="isActive" label="Active" defaultChecked={d?.isActive ?? true} />
          {d ? <p className="text-xs text-muted">Redeemed {d.redemptions} time{d.redemptions === 1 ? "" : "s"}.</p> : null}
          <SubmitButton size="sm">{d ? "Save code" : "Create code"}</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function SpecBadge({ verified, source }: { verified: boolean; source: string | null }) {
  if (verified) return <Badge tone="success">Specs verified</Badge>;
  return <Badge tone={source ? "warning" : "neutral"}>{source ? "Source added — not verified" : "Specs hidden"}</Badge>;
}
