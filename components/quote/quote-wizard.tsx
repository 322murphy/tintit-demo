"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, ArrowRight, Building2, Car, CheckCircle2, Clock, Home, Loader2, ScanLine, ShieldCheck, Tag } from "lucide-react";
import { COVERAGE, COVERAGE_CONFLICTS, coverageLabel, type CoverageKey } from "@/lib/catalog/coverage";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { captureAttribution, track } from "@/components/site/track";
import { Input } from "@/components/ui/field";
import { buttonClass } from "@/components/ui/button";
import type { ActionState } from "@/lib/action";
import type { FilmQuote, QuoteCatalog, QuotePreview } from "@/lib/services/quote-flow";
import { previewQuote, submitAutomotiveQuote, suggestVehicleClass } from "@/app/(site)/quote/actions";
import { Amount, ChoiceCard, Chip, Consents, Honeypot, SectionTitle, StepProgress } from "./ui";
import { PropertyRequest } from "./property-request";
import { formatDuration, SHADE_RULES_NOTE, TIER_LABELS, VLT_EXPLAINER } from "./format";

type Service = "automotive" | "residential" | "commercial";

export type QuoteInitial = {
  service: Service | null;
  vehicleClassId: string | null;
  coverage: CoverageKey[];
  vlt: number | null;
  filmId: string | null;
  ref: string | null;
};

export type PrefillContact = { firstName: string; lastName: string; email: string; phone: string } | null;

type AutoState = {
  year: string;
  make: string;
  makeOther: string;
  model: string;
  modelManual: boolean;
  vin: string;
  vehicleClassId: string | null;
  classTouched: boolean;
  coverage: CoverageKey[];
  hasRemoval: boolean;
  removal: CoverageKey[];
  addonIds: string[];
  vlt: number | null;
  filmId: string | null;
  promoInput: string;
  promoCode: string;
  locationId: string;
};

const AUTO_STEPS = ["Vehicle", "Coverage", "Film & shade", "Your details"];

export function QuoteWizard({ catalog, years, makes, initial, prefill }: { catalog: QuoteCatalog; years: number[]; makes: string[]; initial: QuoteInitial; prefill: PrefillContact }) {
  const router = useRouter();
  const [service, setService] = useState<Service | null>(initial.service);
  const [step, setStep] = useState(initial.service === "automotive" ? 1 : 0);
  const started = useRef(false);
  const topRef = useRef<HTMLDivElement>(null);

  const defaultFilm = catalog.films.find((f) => f.id === initial.filmId) ?? catalog.films.find((f) => f.tier === "better") ?? catalog.films[0];
  const [s, setS] = useState<AutoState>({
    year: "",
    make: "",
    makeOther: "",
    model: "",
    modelManual: false,
    vin: "",
    vehicleClassId: initial.vehicleClassId,
    classTouched: Boolean(initial.vehicleClassId),
    coverage: initial.coverage,
    hasRemoval: false,
    removal: [],
    addonIds: [],
    vlt: initial.vlt,
    filmId: defaultFilm?.id ?? null,
    promoInput: "",
    promoCode: "",
    locationId: catalog.locations[0]?.id ?? "",
  });
  const touch = (svc: Service = service ?? "automotive") => {
    if (started.current) return;
    started.current = true;
    track("quote_started", { service: svc });
  };
  const set = (patch: Partial<AutoState>) => {
    touch();
    setS((prev) => ({ ...prev, ...patch }));
  };

  const goTo = (n: number) => {
    setStep(n);
    requestAnimationFrame(() => topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  /* ── Vehicle data ── */
  const make = s.make === "Other" ? s.makeOther.trim() : s.make;
  const [models, setModels] = useState<string[] | "failed" | null>(null);
  const [modelsLoading, setModelsLoading] = useState(false);
  useEffect(() => {
    if (!s.make || s.make === "Other" || !s.year) {
      setModels(null);
      return;
    }
    const ctrl = new AbortController();
    setModelsLoading(true);
    fetch(`/api/public/vehicles/models?make=${encodeURIComponent(s.make)}&year=${s.year}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : { models: null }))
      .then((d: { models: string[] | null }) => setModels(d.models?.length ? d.models : "failed"))
      .catch((e) => {
        if ((e as Error).name !== "AbortError") setModels("failed");
      })
      .finally(() => setModelsLoading(false));
    return () => ctrl.abort();
  }, [s.make, s.year]);
  const manualModel = s.make === "Other" || s.modelManual || models === "failed";

  const [suggestedClassId, setSuggestedClassId] = useState<string | null>(null);
  useEffect(() => {
    if (!make || !s.model.trim()) return;
    let live = true;
    const t = setTimeout(() => {
      suggestVehicleClass({ make, model: s.model.trim() }).then((id) => {
        if (!live || !id) return;
        setSuggestedClassId(id);
        setS((prev) => (prev.classTouched ? prev : { ...prev, vehicleClassId: id }));
      });
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [make, s.model]);

  const [vinOpen, setVinOpen] = useState(false);
  const [vinBusy, setVinBusy] = useState(false);
  const [vinMsg, setVinMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function decode() {
    touch();
    const vin = s.vin.trim().toUpperCase();
    if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) {
      setVinMsg({ ok: false, text: "A VIN is 17 letters and numbers (no I, O or Q)." });
      return;
    }
    setVinBusy(true);
    setVinMsg(null);
    try {
      const r = await fetch(`/api/public/vin/${vin}`);
      const d = (await r.json()) as { ok: boolean; error?: string; vehicle?: { year: number | null; make: string; model: string; bodyClass: string | null }; suggestedClassId?: string | null };
      if (!d.ok || !d.vehicle) {
        setVinMsg({ ok: false, text: d.error ?? "We couldn't decode that VIN — enter your vehicle below." });
        return;
      }
      const v = d.vehicle;
      const known = makes.find((m) => m.toLowerCase() === v.make.toLowerCase());
      setS((prev) => ({
        ...prev,
        year: v.year && years.includes(v.year) ? String(v.year) : prev.year,
        make: known ?? "Other",
        makeOther: known ? "" : titleish(v.make),
        model: v.model,
        modelManual: true,
        vehicleClassId: prev.classTouched ? prev.vehicleClassId : (d.suggestedClassId ?? prev.vehicleClassId),
      }));
      if (d.suggestedClassId) setSuggestedClassId(d.suggestedClassId);
      setVinMsg({ ok: true, text: `Found: ${[v.year, titleish(v.make), v.model].filter(Boolean).join(" ")}${v.bodyClass ? ` · ${v.bodyClass}` : ""}` });
    } catch {
      setVinMsg({ ok: false, text: "VIN lookup is unavailable right now — enter your vehicle below." });
    } finally {
      setVinBusy(false);
    }
  }

  const cls = catalog.vehicleClasses.find((c) => c.id === s.vehicleClassId) ?? null;

  /* ── Live pricing (server-computed) ── */
  const [preview, setPreview] = useState<QuotePreview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const reqId = useRef(0);
  const selection = useMemo(
    () => ({ vehicleClassId: s.vehicleClassId ?? "", locationId: s.locationId, coverage: s.coverage, removal: s.hasRemoval ? s.removal : [], addonIds: s.addonIds, vlt: s.vlt, discountCode: s.promoCode || null }),
    [s.vehicleClassId, s.locationId, s.coverage, s.removal, s.hasRemoval, s.addonIds, s.vlt, s.promoCode],
  );
  const canPrice = service === "automotive" && step >= 2 && Boolean(s.vehicleClassId) && Boolean(s.locationId) && (selection.coverage.length > 0 || selection.removal.length > 0);
  useEffect(() => {
    if (!canPrice) return;
    const id = ++reqId.current;
    setPreviewBusy(true);
    const t = setTimeout(async () => {
      const res = await previewQuote(selection);
      if (id !== reqId.current) return;
      setPreviewBusy(false);
      if (res.ok) {
        setPreview(res.preview);
        setPreviewError(null);
      } else setPreviewError(res.error);
    }, 250);
    return () => clearTimeout(t);
  }, [canPrice, selection]);
  const quote: FilmQuote | null = preview?.films.find((f) => f.filmId === s.filmId) ?? null;
  const needsReview = Boolean(cls?.requiresManualReview || preview?.requiresReview);

  const vltOptions = useMemo(() => Array.from(new Set(catalog.films.flatMap((f) => f.vltOptions))).sort((a, b) => b - a), [catalog.films]);

  /* ── Submit ── */
  const [state, formAction, pending] = useActionState(submitAutomotiveQuote, { ok: false } as ActionState);
  const [reviewDone, setReviewDone] = useState(false);
  const [attribution, setAttribution] = useState("{}");
  useEffect(() => {
    setAttribution(JSON.stringify({ ...captureAttribution(), ...(initial.ref ? { ref: initial.ref } : {}) }));
  }, [initial.ref]);
  const handled = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!state.at || handled.current === state.at || !state.ok) return;
    handled.current = state.at;
    const token = state.data?.token as string | null | undefined;
    track("quote_completed", { service: "automotive", ...(quote ? { value: Math.round(quote.totalCents / 100) } : {}) });
    if (token) router.push(`/e/${token}?new=1`);
    else {
      setReviewDone(true);
      topRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [state, router, quote]);

  /* ── Step validity ── */
  const vehicleOk = Boolean(s.year && make && s.model.trim() && s.vehicleClassId);
  const coverageOk = s.coverage.length > 0 || (s.hasRemoval && s.removal.length > 0);
  const filmOk = needsReview || Boolean(quote?.ok);
  const valid = step === 1 ? vehicleOk : step === 2 ? coverageOk : step === 3 ? filmOk : true;

  if (service && service !== "automotive") {
    return (
      <Frame topRef={topRef} eyebrow={service === "residential" ? "Residential window film" : "Commercial window film"} title="Request a consultation" steps={null} current={0}>
        <PropertyRequest kind={service} locations={catalog.locations} prefill={prefill} referral={initial.ref} onBack={() => setService(null)} onTouch={() => touch(service)} />
      </Frame>
    );
  }

  if (reviewDone) {
    return (
      <Frame topRef={topRef} eyebrow="Instant quote" title="Request received" steps={null} current={0}>
        <div className="mx-auto max-w-xl rounded-3xl border border-border bg-surface p-8 text-center">
          <CheckCircle2 className="mx-auto size-14 text-brand" aria-hidden />
          <h2 className="mt-4 font-display text-2xl font-bold uppercase">A specialist will review your vehicle</h2>
          <p className="mt-3 text-muted">
            {cls?.name ?? "This vehicle"} installs are priced after a quick review. We&apos;ll text you a price shortly
            {catalog.company.phone ? (
              <>
                {" "}— or call us at{" "}
                <a className="font-semibold text-fg underline" href={`tel:${catalog.company.phone.replace(/[^\d+]/g, "")}`}>
                  {catalog.company.phone}
                </a>
              </>
            ) : null}
            .
          </p>
          <p className="mt-4 text-sm text-faint">
            {[s.year, make, s.model].filter(Boolean).join(" ")} · {s.coverage.map(coverageLabel).join(", ")}
          </p>
        </div>
      </Frame>
    );
  }

  if (step === 0 || !service) {
    return (
      <Frame topRef={topRef} eyebrow="Instant quote" title="What are we tinting?" steps={null} current={0}>
        <div className="grid gap-4 sm:grid-cols-3">
          {(
            [
              { key: "automotive", icon: Car, title: "Vehicle", body: "Cars, trucks & SUVs. See live pricing in about two minutes." },
              { key: "residential", icon: Home, title: "Home", body: "Heat, glare, privacy and UV fading. Free in-home consultation." },
              { key: "commercial", icon: Building2, title: "Business", body: "Offices, storefronts and multi-site projects. On-site assessment." },
            ] as const
          ).map((o) => (
            <ChoiceCard
              key={o.key}
              selected={service === o.key}
              onClick={() => {
                touch(o.key);
                setService(o.key);
                if (o.key === "automotive") goTo(1);
              }}
              className="p-6 sm:p-6"
            >
              <o.icon className="size-9 text-brand" aria-hidden />
              <p className="mt-4 font-display text-2xl font-bold uppercase">{o.title}</p>
              <p className="mt-1.5 text-sm text-muted">{o.body}</p>
              <span className="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-brand">
                {o.key === "automotive" ? "Get my price" : "Request a visit"} <ArrowRight className="size-4" aria-hidden />
              </span>
            </ChoiceCard>
          ))}
        </div>
      </Frame>
    );
  }

  const summary = <Summary catalog={catalog} s={s} make={make} cls={cls} quote={quote} preview={preview} busy={previewBusy} needsReview={needsReview} step={step} />;

  const back = () => {
    if (step === 1) {
      setService(null);
      goTo(0);
    } else goTo(step - 1);
  };
  const bar = (
    <MobileBar
      quote={needsReview ? null : quote}
      busy={previewBusy && step >= 2}
      onBack={back}
      onNext={step < 4 ? () => goTo(step + 1) : undefined}
      submitForm={step === 4 ? "quote-contact-form" : undefined}
      disabled={!valid || pending}
      pending={pending}
      label={step === 4 ? (needsReview ? "Send" : "See my quote") : "Continue"}
    />
  );

  return (
    <Frame topRef={topRef} eyebrow="Instant quote" title={AUTO_STEPS[step - 1]} steps={AUTO_STEPS} current={step - 1} aside={summary} bar={bar}>
      {step === 1 ? (
        <div className="space-y-8">
          <div>
            <SectionTitle title="Your vehicle" description="We use this to match the right price for your glass." />
            <div className="grid gap-4 sm:grid-cols-3">
              <SelectBox label="Year" value={s.year} onChange={(v) => set({ year: v, model: s.modelManual ? s.model : "" })} options={years.map((y) => ({ value: String(y), label: String(y) }))} placeholder="Year" />
              <SelectBox
                label="Make"
                value={s.make}
                onChange={(v) => set({ make: v, model: "", modelManual: v === "Other" })}
                options={[...makes.map((m) => ({ value: m, label: m })), { value: "Other", label: "Other make…" }]}
                placeholder="Make"
              />
              {manualModel ? (
                <Input label="Model" name="model_text" value={s.model} onChange={(e) => set({ model: e.target.value })} placeholder="e.g. Camry" className="h-12 text-base" maxLength={80} autoComplete="off" />
              ) : (
                <SelectBox
                  label={modelsLoading ? "Model (loading…)" : "Model"}
                  value={s.model}
                  onChange={(v) => (v === "__manual" ? set({ modelManual: true, model: "" }) : set({ model: v }))}
                  options={[...(Array.isArray(models) ? models.map((m) => ({ value: m, label: m })) : []), { value: "__manual", label: "Not listed — type it in" }]}
                  placeholder={!s.year || !s.make ? "Choose year & make" : modelsLoading ? "Loading models…" : "Model"}
                  disabled={!s.year || !s.make || modelsLoading}
                />
              )}
            </div>
            {s.make === "Other" ? <Input wrapperClassName="mt-4 sm:max-w-xs" label="Make" name="make_text" value={s.makeOther} onChange={(e) => set({ makeOther: e.target.value })} className="h-12 text-base" maxLength={60} /> : null}
            {models === "failed" && s.make !== "Other" ? <p className="mt-2 text-xs text-muted">We couldn&apos;t load the model list right now — just type your model.</p> : null}
            <div className="mt-4">
              <button type="button" onClick={() => setVinOpen((v) => !v)} className="inline-flex items-center gap-2 text-sm font-semibold text-brand hover:underline" aria-expanded={vinOpen}>
                <ScanLine className="size-4" aria-hidden /> Have your VIN? Fill it in automatically
              </button>
              {vinOpen ? (
                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
                  <Input label="VIN (optional)" name="vin_lookup" value={s.vin} onChange={(e) => set({ vin: e.target.value.toUpperCase() })} maxLength={17} className="h-12 font-mono text-base uppercase tracking-wider" wrapperClassName="sm:w-80" autoComplete="off" />
                  <button type="button" onClick={decode} disabled={vinBusy} className={buttonClass("outline", "lg")}>
                    {vinBusy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} Decode VIN
                  </button>
                </div>
              ) : null}
              {vinMsg ? <p className={cn("mt-2 text-sm", vinMsg.ok ? "text-success" : "text-warning")} role="status">{vinMsg.text}</p> : null}
            </div>
          </div>
          <div>
            <SectionTitle title="Body style" description={suggestedClassId ? "We picked the closest match — change it if it doesn't look right." : "Pick the closest match. This sets the price for your glass."} />
            <div className="flex flex-wrap gap-2">
              {catalog.vehicleClasses.map((c) => (
                <Chip key={c.id} selected={s.vehicleClassId === c.id} badge={c.id === suggestedClassId ? "Suggested" : undefined} onClick={() => set({ vehicleClassId: c.id, classTouched: true })}>
                  {c.name}
                </Chip>
              ))}
            </div>
            {cls?.requiresManualReview ? <Notice>{cls.name} vehicles are priced by a specialist. Continue and we&apos;ll text you a price after a quick review.</Notice> : null}
          </div>
        </div>
      ) : null}

      {step === 2 ? <CoverageStep catalog={catalog} s={s} set={set} /> : null}

      {step === 3 ? (
        <div className="space-y-8">
          {needsReview ? (
            <div className="rounded-2xl border border-border bg-surface p-6">
              <AlertTriangle className="size-7 text-brand" aria-hidden />
              <h2 className="mt-3 font-display text-xl font-bold uppercase">This one needs a specialist</h2>
              <p className="mt-2 text-sm text-muted">{preview?.reviewReasons[0] ?? `${cls?.name ?? "This vehicle"} installs are quoted after a quick review.`} Continue to send your details — we&apos;ll text you an exact price.</p>
            </div>
          ) : (
            <>
              <div>
                <SectionTitle title="Choose your shade" description={VLT_EXPLAINER} />
                <div className="flex flex-wrap gap-2">
                  {vltOptions.map((v) => (
                    <Chip key={v} selected={s.vlt === v} onClick={() => set({ vlt: v })}>
                      {v}%
                    </Chip>
                  ))}
                  <Chip selected={s.vlt === null} onClick={() => set({ vlt: null })}>
                    Not sure yet
                  </Chip>
                </div>
                <ShadeScale vlt={s.vlt} />
                <p className="mt-2 text-xs text-faint">{SHADE_RULES_NOTE}</p>
              </div>
              <div>
                <SectionTitle title="Choose your film" description="Prices are calculated live for your vehicle, windows and studio." />
                {previewError ? <Notice tone="danger">{previewError}</Notice> : null}
                <div className="grid gap-4 md:grid-cols-3">
                  {catalog.films.map((f) => {
                    const q = preview?.films.find((x) => x.filmId === f.id);
                    const off = q && !q.ok;
                    return (
                      <ChoiceCard key={f.id} selected={s.filmId === f.id} onClick={() => set({ filmId: f.id })} disabled={Boolean(off)} className="flex h-full flex-col">
                        {f.tier ? <span className={cn("self-start rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-widest", f.tier === "best" ? "bg-brand text-brand-ink" : "bg-surface-3 text-fg")}>{TIER_LABELS[f.tier]}</span> : null}
                        <p className="mt-3 font-display text-xl font-bold uppercase leading-tight">{f.name}</p>
                        <p className="text-xs font-semibold uppercase tracking-wide text-brand">{f.technologyLabel}</p>
                        {f.technologyNote ? <p className="mt-2 text-sm text-muted">{f.technologyNote}</p> : null}
                        {f.specs?.length ? (
                          <ul className="mt-2 space-y-0.5 text-xs text-muted">
                            {f.specs.map((sp) => (
                              <li key={sp.label}>
                                {sp.label}: <span className="font-semibold text-fg">{sp.value}</span>
                              </li>
                            ))}
                            {f.specSource ? <li className="text-faint">Source: {f.specSource}</li> : null}
                          </ul>
                        ) : null}
                        {f.warrantyLabel ? (
                          <p className="mt-3 flex items-start gap-1.5 text-xs text-muted">
                            <ShieldCheck className="mt-px size-3.5 shrink-0 text-brand" aria-hidden /> {f.warrantyLabel}
                          </p>
                        ) : null}
                        <div className="mt-auto pt-4">
                          {!q ? (
                            <span className="block h-8 w-28 animate-pulse rounded bg-surface-3" aria-label="Calculating price" />
                          ) : off ? (
                            <p className="text-sm font-medium text-warning">{s.vlt !== null && !f.vltOptions.includes(s.vlt) ? `Not offered in ${s.vlt}%` : q.unavailableReason}</p>
                          ) : (
                            <>
                              <Amount cents={q.totalCents} className="font-display text-3xl font-bold" />
                              <p className="text-xs text-muted">{q.depositCents > 0 ? `${formatCents(q.depositCents)} deposit to book` : "No deposit required"}</p>
                            </>
                          )}
                        </div>
                      </ChoiceCard>
                    );
                  })}
                </div>
              </div>
              <PromoField s={s} set={set} preview={preview} quote={quote} />
            </>
          )}
        </div>
      ) : null}

      {step === 4 ? (
        <form id="quote-contact-form" action={formAction} noValidate className="space-y-6">
          <SectionTitle title="Where should we send your quote?" description="Your quote opens on the next screen — no waiting." />
          <input type="hidden" name="quote" value={JSON.stringify({ year: s.year ? Number(s.year) : null, make, model: s.model.trim(), vin: /^[A-HJ-NPR-Z0-9]{17}$/.test(s.vin.trim()) ? s.vin.trim() : null, filmId: s.filmId, selection: { vehicleClassId: s.vehicleClassId, coverage: s.coverage, removal: s.hasRemoval ? s.removal : [], addonIds: s.addonIds, vlt: s.vlt, discountCode: s.promoCode || null } })} />
          <input type="hidden" name="attribution" value={attribution} />
          <Honeypot />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="First name" name="firstName" autoComplete="given-name" required defaultValue={prefill?.firstName} error={state.fieldErrors?.firstName} className="h-12 text-base" />
            <Input label="Last name" name="lastName" autoComplete="family-name" required defaultValue={prefill?.lastName} error={state.fieldErrors?.lastName} className="h-12 text-base" />
            <Input label="Email" name="email" type="email" autoComplete="email" inputMode="email" required defaultValue={prefill?.email} error={state.fieldErrors?.email} className="h-12 text-base" />
            <Input label="Mobile phone" name="phone" type="tel" autoComplete="tel" inputMode="tel" required defaultValue={prefill?.phone} error={state.fieldErrors?.phone} className="h-12 text-base" />
          </div>
          <SelectBox label="Preferred studio" name="locationId" value={s.locationId} onChange={(v) => set({ locationId: v })} options={catalog.locations.map((l) => ({ value: l.id, label: [l.name, l.city].filter(Boolean).join(" — ") }))} error={state.fieldErrors?.locationId} />
          <Consents />
          {state.error && !state.ok ? (
            <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">
              {Object.keys(state.fieldErrors ?? {}).some((k) => k.startsWith("quote")) ? "Some vehicle or window details are missing — go back a step and check them." : state.error}
            </p>
          ) : null}
          <button type="submit" disabled={pending} className={buttonClass("primary", "xl", "hidden w-full sm:w-auto lg:inline-flex")}>
            {pending ? <Loader2 className="size-5 animate-spin" aria-hidden /> : null}
            {needsReview ? "Send to a specialist" : "See my quote"}
          </button>
        </form>
      ) : null}

      <div className="mt-10 hidden items-center justify-between gap-3 lg:flex">
        <button type="button" onClick={back} className={buttonClass("ghost", "lg")}>
          <ArrowLeft className="size-4" aria-hidden /> Back
        </button>
        {step < 4 ? (
          <button type="button" onClick={() => goTo(step + 1)} disabled={!valid} className={buttonClass("primary", "xl")}>
            Continue <ArrowRight className="size-5" aria-hidden />
          </button>
        ) : null}
      </div>
    </Frame>
  );
}

function titleish(s: string) {
  return s.length > 3 ? s.charAt(0) + s.slice(1).toLowerCase() : s;
}

function Frame({ topRef, eyebrow, title, steps, current, aside, bar, children }: { topRef: React.RefObject<HTMLDivElement | null>; eyebrow: string; title: string; steps: string[] | null; current: number; aside?: React.ReactNode; bar?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="theme-site min-h-[80vh] bg-bg text-fg">
      <div ref={topRef} className="scroll-mt-[72px] xl:scroll-mt-20" />
      <div className="sticky top-[72px] z-30 border-b border-border bg-bg/90 backdrop-blur xl:top-20">
        <div className="mx-auto max-w-6xl px-4 py-3 sm:px-6">
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-brand">{eyebrow}</p>
              <h1 className="truncate font-display text-2xl font-bold uppercase sm:text-3xl">{title}</h1>
            </div>
            {steps ? (
              <p className="shrink-0 pb-1 text-xs text-muted">
                Step {current + 1} of {steps.length}
              </p>
            ) : null}
          </div>
          {steps ? <StepProgress steps={steps} current={current} /> : null}
        </div>
      </div>
      <div className={cn("mx-auto max-w-6xl px-4 pb-36 pt-6 sm:px-6 lg:pb-16 lg:pt-8", aside && "lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-10")}>
        <div className="min-w-0 animate-[rise_0.4s_ease-out_both]" key={title}>
          {children}
        </div>
        {aside ? (
          <aside className="hidden lg:block" aria-label="Quote summary">
            <div className="sticky top-[calc(72px+8rem)] xl:top-[calc(80px+8rem)]">{aside}</div>
          </aside>
        ) : null}
      </div>
      {bar}
    </div>
  );
}

function SelectBox({ label, value, onChange, options, placeholder, disabled, name, error }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; placeholder?: string; disabled?: boolean; name?: string; error?: string }) {
  const id = `qs-${label.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-fg">
        {label}
      </label>
      <select
        id={id}
        name={name}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        className="block h-12 w-full rounded-lg border border-border-strong bg-surface px-3 text-base text-fg shadow-sm focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/30 disabled:opacity-60"
      >
        {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {error ? <p className="mt-1 text-xs font-medium text-danger">{error}</p> : null}
    </div>
  );
}

function Notice({ children, tone = "brand" }: { children: React.ReactNode; tone?: "brand" | "danger" }) {
  return <p className={cn("mt-4 rounded-xl px-4 py-3 text-sm", tone === "danger" ? "bg-danger-bg text-danger" : "bg-brand/10 text-fg ring-1 ring-brand/30")}>{children}</p>;
}

function CoverageStep({ catalog, s, set }: { catalog: QuoteCatalog; s: AutoState; set: (p: Partial<AutoState>) => void }) {
  const activePkg = catalog.packages.filter((p) => p.coverageKeys.every((k) => s.coverage.includes(k))).sort((a, b) => b.coverageKeys.length - a.coverageKeys.length)[0];
  const toggle = (key: CoverageKey) => {
    let next = s.coverage.includes(key) ? s.coverage.filter((k) => k !== key) : [...s.coverage, key];
    for (const [a, b] of COVERAGE_CONFLICTS) {
      if (key === a && next.includes(a)) next = next.filter((k) => k !== b);
      if (key === b && next.includes(b)) next = next.filter((k) => k !== a);
    }
    set({ coverage: next });
  };
  return (
    <div className="space-y-8">
      <div>
        <SectionTitle title="Pick a package" description="Packages bundle the most popular windows. You can fine-tune below." />
        <div className="grid gap-3 sm:grid-cols-3">
          {catalog.packages.map((p) => (
            <ChoiceCard key={p.id} selected={activePkg?.id === p.id} onClick={() => set({ coverage: [...p.coverageKeys] })}>
              <p className="pr-8 font-display text-lg font-bold uppercase">{p.name}</p>
              {p.description ? <p className="mt-1 text-sm text-muted">{p.description}</p> : null}
              {p.discountCents > 0 ? (
                <p className="mt-3 inline-flex items-center gap-1 rounded-full bg-brand/15 px-2 py-0.5 text-xs font-semibold text-brand">
                  <Tag className="size-3" aria-hidden /> Save {formatCents(p.discountCents)}
                </p>
              ) : null}
            </ChoiceCard>
          ))}
        </div>
      </div>
      <div>
        <SectionTitle title="Windows" description="Tap to add or remove individual glass." />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {COVERAGE.map((c) => (
            <ChoiceCard key={c.key} selected={s.coverage.includes(c.key)} onClick={() => toggle(c.key)} className="p-3 sm:p-4">
              <p className="pr-6 text-sm font-semibold">{c.label}</p>
            </ChoiceCard>
          ))}
        </div>
      </div>
      <div>
        <SectionTitle title="Existing tint?" description="Old or failing film has to come off first." />
        <div className="flex flex-wrap gap-2">
          <Chip selected={!s.hasRemoval} onClick={() => set({ hasRemoval: false })}>
            No existing tint
          </Chip>
          <Chip selected={s.hasRemoval} onClick={() => set({ hasRemoval: true, removal: s.removal.length ? s.removal : s.coverage.filter((k) => ["front_two", "rear_sides", "rear_windshield"].includes(k)) })}>
            Yes, remove old tint
          </Chip>
        </div>
        {s.hasRemoval ? (
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Windows with existing tint">
            {COVERAGE.map((c) => (
              <Chip key={c.key} className="min-h-9 px-3 text-xs" selected={s.removal.includes(c.key)} onClick={() => set({ removal: s.removal.includes(c.key) ? s.removal.filter((k) => k !== c.key) : [...s.removal, c.key] })}>
                {c.short}
              </Chip>
            ))}
          </div>
        ) : null}
      </div>
      {catalog.addons.length ? (
        <div>
          <SectionTitle title="Add-ons" description="Optional extras, done during the same visit." />
          <div className="grid gap-3 sm:grid-cols-2">
            {catalog.addons.map((a) => (
              <ChoiceCard key={a.id} selected={s.addonIds.includes(a.id)} onClick={() => set({ addonIds: s.addonIds.includes(a.id) ? s.addonIds.filter((x) => x !== a.id) : [...s.addonIds, a.id] })}>
                <div className="flex items-start justify-between gap-3 pr-8">
                  <div>
                    <p className="font-semibold">{a.name}</p>
                    {a.description ? <p className="mt-0.5 text-sm text-muted">{a.description}</p> : null}
                  </div>
                  <p className="tabular shrink-0 font-semibold">+{formatCents(a.priceCents)}</p>
                </div>
              </ChoiceCard>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ShadeScale({ vlt }: { vlt: number | null }) {
  const opacity = vlt === null ? 0.4 : Math.min(0.92, Math.max(0.05, 1 - vlt / 100));
  return (
    <div className="mt-4 flex items-center gap-4 rounded-2xl border border-border bg-surface p-3">
      <div className="relative h-16 w-28 overflow-hidden rounded-lg bg-gradient-to-br from-sky-300 via-sky-200 to-amber-100" aria-hidden>
        <div className="absolute inset-0 bg-black transition-opacity duration-300" style={{ opacity }} />
      </div>
      <p className="text-sm text-muted">{vlt === null ? "No problem — we'll help you choose in person. Pricing is the same for every shade." : `${vlt}% lets about ${vlt}% of visible light through. Preview is illustrative only.`}</p>
    </div>
  );
}

function PromoField({ s, set, preview, quote }: { s: AutoState; set: (p: Partial<AutoState>) => void; preview: QuotePreview | null; quote: FilmQuote | null }) {
  const promo = preview?.promo;
  const warning = quote?.warnings.find((w) => w.startsWith("Promo"));
  return (
    <div className="rounded-2xl border border-border bg-surface p-4">
      <label htmlFor="promo" className="text-sm font-semibold">
        Promo code
      </label>
      <div className="mt-2 flex gap-2">
        <input
          id="promo"
          value={s.promoInput}
          onChange={(e) => set({ promoInput: e.target.value.toUpperCase() })}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              set({ promoCode: s.promoInput.trim() });
            }
          }}
          maxLength={40}
          className="h-11 w-full max-w-56 rounded-lg border border-border-strong bg-surface-2 px-3 font-mono text-sm uppercase tracking-wider text-fg focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/30"
          placeholder="CODE"
          autoComplete="off"
        />
        <button type="button" className={buttonClass("outline", "md", "h-11")} onClick={() => set({ promoCode: s.promoInput.trim() })}>
          Apply
        </button>
        {s.promoCode ? (
          <button type="button" className={buttonClass("ghost", "md", "h-11")} onClick={() => set({ promoCode: "", promoInput: "" })}>
            Remove
          </button>
        ) : null}
      </div>
      {s.promoCode && promo?.code === s.promoCode.toUpperCase() ? (
        <p className={cn("mt-2 text-sm", quote && quote.promoCents > 0 ? "text-success" : "text-warning")} role="status">
          {!promo.recognized ? `We don't recognize ${promo.code}, or it has expired.` : quote && quote.promoCents > 0 ? `${promo.code} applied — you save ${formatCents(quote.promoCents)}.` : (warning ?? `${promo.code} doesn't apply to this selection.`)}
        </p>
      ) : null}
    </div>
  );
}

function Summary({ catalog, s, make, cls, quote, preview, busy, needsReview, step }: { catalog: QuoteCatalog; s: AutoState; make: string; cls: QuoteCatalog["vehicleClasses"][number] | null; quote: FilmQuote | null; preview: QuotePreview | null; busy: boolean; needsReview: boolean; step: number }) {
  const film = catalog.films.find((f) => f.id === s.filmId);
  const vehicle = [s.year, make, s.model].filter(Boolean).join(" ");
  const loc = catalog.locations.find((l) => l.id === s.locationId);
  return (
    <div className="rounded-3xl border border-border bg-surface p-5">
      <div className="flex items-center justify-between">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-muted">Your quote</p>
        {busy ? <Loader2 className="size-4 animate-spin text-muted" aria-label="Updating price" /> : null}
      </div>
      <dl className="mt-3 space-y-2 text-sm">
        <Row label="Vehicle" value={vehicle || "—"} />
        <Row label="Body style" value={cls?.name ?? "—"} />
        <Row label="Windows" value={s.coverage.length ? s.coverage.map((k) => COVERAGE.find((c) => c.key === k)?.short ?? k).join(", ") : "—"} />
        {step >= 3 && !needsReview ? <Row label="Film" value={film ? `${film.name}${s.vlt !== null ? ` · ${s.vlt}%` : ""}` : "—"} /> : null}
        {loc ? <Row label="Studio" value={loc.name} /> : null}
      </dl>
      <div className="hairline my-4" />
      {needsReview ? (
        <p className="text-sm text-muted">A specialist will price this vehicle after a quick review.</p>
      ) : quote?.ok ? (
        <>
          <ul className="space-y-1.5 text-sm">
            {quote.lines.map((l, i) => (
              <li key={i} className={cn("flex justify-between gap-3", l.totalCents < 0 && "text-success")}>
                <span className="text-muted">{l.description}</span>
                <span className="tabular shrink-0">{formatCents(l.totalCents)}</span>
              </li>
            ))}
            <li className="flex justify-between gap-3 text-muted">
              <span>Tax</span>
              <span className="tabular">{formatCents(quote.taxCents)}</span>
            </li>
          </ul>
          <div className="mt-4 flex items-end justify-between">
            <span className="text-sm font-semibold">Total</span>
            <Amount cents={quote.totalCents} className="font-display text-3xl font-bold" />
          </div>
          {quote.discountCents > 0 ? <p className="mt-1 text-right text-xs font-semibold text-success">You save {formatCents(quote.discountCents)}</p> : null}
          <div className="mt-4 space-y-1.5 text-xs text-muted">
            {quote.depositCents > 0 ? <p>Deposit to book: <span className="font-semibold text-fg">{formatCents(quote.depositCents)}</span> (applied to your total)</p> : null}
            <p className="flex items-center gap-1.5">
              <Clock className="size-3.5" aria-hidden /> {formatDuration(quote.durationMin)}
            </p>
            {film?.warrantyLabel ? (
              <p className="flex items-center gap-1.5">
                <ShieldCheck className="size-3.5" aria-hidden /> {film.warrantyLabel}
              </p>
            ) : null}
          </div>
        </>
      ) : (
        <p className="text-sm text-muted">{preview && quote && !quote.ok ? quote.unavailableReason : "Choose your windows to see live pricing."}</p>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="truncate text-right font-medium">{value}</dd>
    </div>
  );
}

function MobileBar({ quote, busy, onBack, onNext, submitForm, disabled, pending, label }: { quote: FilmQuote | null; busy: boolean; onBack: () => void; onNext?: () => void; submitForm?: string; disabled: boolean; pending: boolean; label: string }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-bg/95 px-4 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-3 backdrop-blur lg:hidden">
      <div className="mx-auto flex max-w-xl items-center gap-3">
        <button type="button" onClick={onBack} className="grid size-12 shrink-0 place-items-center rounded-xl border border-border-strong text-fg" aria-label="Back">
          <ArrowLeft className="size-5" aria-hidden />
        </button>
        <div className="min-w-0 flex-1">
          {quote?.ok ? (
            <>
              <p className="text-[11px] uppercase tracking-wide text-muted">Total {busy ? "· updating" : ""}</p>
              <Amount cents={quote.totalCents} className="font-display text-2xl font-bold leading-none" />
            </>
          ) : (
            <p className="text-xs text-muted">{busy ? "Calculating…" : "Live price appears as you choose"}</p>
          )}
        </div>
        {submitForm ? (
          <button type="submit" form={submitForm} disabled={disabled} className={buttonClass("primary", "lg", "h-12 shrink-0")}>
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} {label}
          </button>
        ) : (
          <button type="button" onClick={onNext} disabled={disabled} className={buttonClass("primary", "lg", "h-12 shrink-0")}>
            {label} <ArrowRight className="size-4" aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}
