"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Loader2, Star } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Input, Select, Textarea, inputClass } from "@/components/ui/field";
import { Alert, Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { COVERAGE, type CoverageKey } from "@/lib/catalog/coverage";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { createAutomotiveEstimateAction, previewAutomotive, type PreviewOption } from "../actions";

type VehicleOpt = { id: string; label: string; classId: string | null };
type FilmOpt = { id: string; name: string; technology: string; tier: string | null; vltOptions: number[] };

const NEW = "__new__";

export function AutoBuilder({
  customerId,
  leadId,
  vehicles,
  defaultVehicleId,
  classes,
  locations,
  defaultLocationId,
  films,
  addons,
  fleetName,
}: {
  customerId: string;
  leadId: string | null;
  vehicles: VehicleOpt[];
  defaultVehicleId: string | null;
  classes: { id: string; name: string; review: boolean }[];
  locations: { id: string; name: string }[];
  defaultLocationId: string | null;
  films: FilmOpt[];
  addons: { id: string; name: string; priceCents: number }[];
  fleetName: string | null;
}) {
  const initialVehicle = defaultVehicleId ?? vehicles[0]?.id ?? NEW;
  const [vehicleId, setVehicleId] = useState<string>(initialVehicle);
  const [classId, setClassId] = useState<string>(vehicles.find((v) => v.id === initialVehicle)?.classId ?? "");
  const [locationId, setLocationId] = useState<string>(defaultLocationId ?? locations[0]?.id ?? "");
  const [coverage, setCoverage] = useState<CoverageKey[]>(["front_two", "rear_sides", "rear_windshield"]);
  const [removal, setRemoval] = useState<CoverageKey[]>([]);
  const [addonIds, setAddonIds] = useState<string[]>([]);
  const [filmIds, setFilmIds] = useState<string[]>(films.map((f) => f.id));
  const [recommended, setRecommended] = useState<string>(films.find((f) => f.tier === "better")?.id ?? films[0]?.id ?? "");
  const [vlt, setVlt] = useState<string>("");
  const [promo, setPromo] = useState("");
  const [preview, setPreview] = useState<PreviewOption[]>([]);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const req = useRef(0);

  const vltChoices = useMemo(() => {
    const chosen = films.filter((f) => filmIds.includes(f.id));
    if (!chosen.length) return [];
    return chosen.map((f) => f.vltOptions).reduce((acc, opts) => (opts.length ? acc.filter((v) => opts.includes(v)) : acc), Array.from(new Set(chosen.flatMap((f) => f.vltOptions))).sort((a, b) => a - b));
  }, [films, filmIds]);

  useEffect(() => {
    if (vlt && !vltChoices.includes(Number(vlt))) setVlt("");
  }, [vlt, vltChoices]);

  useEffect(() => {
    if (!classId || !locationId || !filmIds.length) {
      setPreview([]);
      return;
    }
    const mine = ++req.current;
    const t = setTimeout(async () => {
      setLoading(true);
      const res = await previewAutomotive({ customerId, vehicleClassId: classId, locationId, filmIds, coverage, removal, addonIds, vlt: vlt ? Number(vlt) : null, discountCode: promo.trim() || null });
      if (mine !== req.current) return;
      setLoading(false);
      if (!res.ok) {
        setPreviewError(res.error ?? "Preview unavailable.");
        setPreview([]);
      } else {
        setPreviewError(null);
        setPreview(res.options);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [customerId, classId, locationId, filmIds, coverage, removal, addonIds, vlt, promo]);

  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const cls = classes.find((c) => c.id === classId);

  return (
    <ActionForm action={createAutomotiveEstimateAction} redirectTo={(s) => (s.data?.id ? `/admin/estimates/${String(s.data.id)}` : undefined)}>
      {(state) => (
        <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
          <div className="space-y-6">
            <input type="hidden" name="customerId" value={customerId} />
            {leadId ? <input type="hidden" name="leadId" value={leadId} /> : null}
            {vehicleId !== NEW ? <input type="hidden" name="vehicleId" value={vehicleId} /> : null}
            {coverage.map((k) => (
              <input key={k} type="hidden" name="coverage[]" value={k} />
            ))}
            {removal.map((k) => (
              <input key={k} type="hidden" name="removal[]" value={k} />
            ))}
            {addonIds.map((k) => (
              <input key={k} type="hidden" name="addonIds[]" value={k} />
            ))}
            {filmIds.map((k) => (
              <input key={k} type="hidden" name="filmIds[]" value={k} />
            ))}

            <Card>
              <CardHeader title="Vehicle" description={fleetName ? `Account pricing for ${fleetName} applies automatically.` : undefined} />
              <CardBody className="grid gap-4 sm:grid-cols-2">
                <Select
                  label="Vehicle"
                  value={vehicleId}
                  onChange={(e) => {
                    setVehicleId(e.target.value);
                    const v = vehicles.find((x) => x.id === e.target.value);
                    if (v?.classId) setClassId(v.classId);
                  }}
                  options={[...vehicles.map((v) => ({ value: v.id, label: v.label })), { value: NEW, label: "+ Add a new vehicle" }]}
                  error={fieldError(state, "vehicleId")}
                />
                <Select label="Vehicle class" name="vehicleClassId" required value={classId} onChange={(e) => setClassId(e.target.value)} placeholder="Choose class" options={classes.map((c) => ({ value: c.id, label: `${c.name}${c.review ? " (specialist review)" : ""}` }))} error={fieldError(state, "vehicleClassId")} />
                {vehicleId === NEW ? (
                  <div className="grid gap-3 sm:col-span-2 sm:grid-cols-4">
                    <Input label="Year" name="newYear" inputMode="numeric" error={fieldError(state, "newYear")} />
                    <Input label="Make" name="newMake" required error={fieldError(state, "newMake")} />
                    <Input label="Model" name="newModel" required error={fieldError(state, "newModel")} />
                    <Input label="Color" name="newColor" />
                  </div>
                ) : null}
                <Select label="Location" name="locationId" required value={locationId} onChange={(e) => setLocationId(e.target.value)} options={locations.map((l) => ({ value: l.id, label: l.name }))} error={fieldError(state, "locationId")} />
                {cls?.review ? <Alert tone="warning" className="sm:col-span-2">{cls.name} vehicles are priced by a specialist — the estimate will be saved for review.</Alert> : null}
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Coverage" description="Which glass gets film, and which existing film must come off." />
              <CardBody className="grid gap-6 sm:grid-cols-2">
                <fieldset>
                  <legend className="mb-2 text-sm font-medium">Install film on</legend>
                  <div className="space-y-1.5">
                    {COVERAGE.map((c) => (
                      <label key={c.key} className="flex cursor-pointer items-center gap-2 text-sm">
                        <input type="checkbox" checked={coverage.includes(c.key)} onChange={() => setCoverage((l) => toggle(l, c.key))} className="size-4 accent-[var(--brand)]" />
                        {c.label}
                      </label>
                    ))}
                  </div>
                  {fieldError(state, "coverage") ? <p className="mt-1 text-xs text-danger">{fieldError(state, "coverage")}</p> : null}
                </fieldset>
                <fieldset>
                  <legend className="mb-2 text-sm font-medium">Remove existing tint from</legend>
                  <div className="space-y-1.5">
                    {COVERAGE.map((c) => (
                      <label key={c.key} className="flex cursor-pointer items-center gap-2 text-sm">
                        <input type="checkbox" checked={removal.includes(c.key)} onChange={() => setRemoval((l) => toggle(l, c.key))} className="size-4 accent-[var(--brand)]" />
                        {c.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                {addons.length ? (
                  <fieldset className="sm:col-span-2">
                    <legend className="mb-2 text-sm font-medium">Add-ons</legend>
                    <div className="flex flex-wrap gap-2">
                      {addons.map((a) => (
                        <label key={a.id} className={cn("flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm", addonIds.includes(a.id) ? "border-brand bg-brand/5" : "border-border")}>
                          <input type="checkbox" checked={addonIds.includes(a.id)} onChange={() => setAddonIds((l) => toggle(l, a.id))} className="size-4 accent-[var(--brand)]" />
                          {a.name} <span className="text-muted">{formatCents(a.priceCents)}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ) : null}
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Film options" description="Each film becomes a side-by-side option for the customer." />
              <CardBody className="space-y-4">
                <div className="grid gap-2 sm:grid-cols-3">
                  {films.map((f) => (
                    <div key={f.id} className={cn("rounded-lg border p-3 text-sm", filmIds.includes(f.id) ? "border-brand bg-brand/5" : "border-border")}>
                      <label className="flex cursor-pointer items-start gap-2">
                        <input
                          type="checkbox"
                          checked={filmIds.includes(f.id)}
                          onChange={() =>
                            setFilmIds((l) => {
                              const next = toggle(l, f.id);
                              if (!next.includes(recommended)) setRecommended(next[0] ?? "");
                              return next;
                            })
                          }
                          className="mt-0.5 size-4 accent-[var(--brand)]"
                        />
                        <span>
                          <span className="block font-medium">{f.name}</span>
                          <span className="block text-xs text-muted">
                            {f.technology}
                            {f.tier ? ` · ${f.tier}` : ""}
                          </span>
                        </span>
                      </label>
                      {filmIds.includes(f.id) ? (
                        <label className="mt-2 flex cursor-pointer items-center gap-1.5 text-xs">
                          <input type="radio" name="recommendedFilmId" value={f.id} checked={recommended === f.id} onChange={() => setRecommended(f.id)} className="accent-[var(--brand)]" />
                          <Star className={cn("size-3.5", recommended === f.id ? "text-brand" : "text-faint")} aria-hidden /> Recommended
                        </label>
                      ) : null}
                    </div>
                  ))}
                </div>
                {fieldError(state, "filmIds") ? <p className="text-xs text-danger">{fieldError(state, "filmIds")}</p> : null}
                <div className="grid gap-4 sm:grid-cols-2">
                  <Select label="Shade (VLT)" name="vlt" value={vlt} onChange={(e) => setVlt(e.target.value)} placeholder="Customer to choose" options={vltChoices.map((v) => ({ value: String(v), label: `${v}%` }))} hint="Only shades available in every selected film are listed." />
                  <div>
                    <label htmlFor="discountCode" className="mb-1 block text-sm font-medium text-fg">
                      Promo code
                    </label>
                    <input id="discountCode" name="discountCode" value={promo} onChange={(e) => setPromo(e.target.value.toUpperCase())} maxLength={40} className={cn(inputClass, "uppercase")} placeholder="e.g. WELCOME10" />
                  </div>
                </div>
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Notes" />
              <CardBody className="grid gap-4 sm:grid-cols-2">
                <Textarea label="Notes for the customer" name="notesCustomer" placeholder="Shown on the estimate" />
                <Textarea label="Internal notes" name="notesInternal" placeholder="Staff only" />
              </CardBody>
            </Card>
          </div>

          <aside className="xl:sticky xl:top-20 xl:self-start">
            <Card>
              <CardHeader title="Live price preview" description="Calculated by the pricing engine with your location, fleet and promo rules." actions={loading ? <Loader2 className="size-4 animate-spin text-faint" aria-label="Updating" /> : null} />
              <CardBody className="space-y-3">
                {!classId ? <p className="text-sm text-muted">Choose a vehicle class to see prices.</p> : null}
                {previewError ? <Alert tone="danger">{previewError}</Alert> : null}
                {preview.map((o) => (
                  <div key={o.filmId} className={cn("rounded-lg border p-3", o.filmId === recommended ? "border-brand" : "border-border")}>
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-sm font-semibold">
                        {o.name}
                        {o.filmId === recommended ? <Star className="ml-1 inline size-3.5 text-brand" aria-label="Recommended" /> : null}
                      </p>
                      <p className="tabular text-lg font-semibold">{o.ok ? formatCents(o.totalCents) : "—"}</p>
                    </div>
                    {o.ok ? (
                      <>
                        <ul className="mt-1 space-y-0.5 text-xs text-muted">
                          {o.lines.map((l, i) => (
                            <li key={i} className={cn("flex justify-between gap-2", l.totalCents < 0 && "text-success")}>
                              <span className="truncate">{l.description}</span>
                              <span className="tabular shrink-0">{formatCents(l.totalCents)}</span>
                            </li>
                          ))}
                          <li className="flex justify-between gap-2 border-t border-border pt-0.5">
                            <span>Tax</span>
                            <span className="tabular">{formatCents(o.taxCents)}</span>
                          </li>
                        </ul>
                        <p className="mt-1 text-xs text-faint">
                          Deposit {formatCents(o.depositCents)} · ~{Math.round(o.durationMin / 6) / 10} h
                        </p>
                      </>
                    ) : (
                      <p className="mt-1 flex items-start gap-1 text-xs text-warning">
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                        {o.reasons.join(" ") || "Needs review."}
                      </p>
                    )}
                    {o.warnings.length ? <p className="mt-1 text-xs text-muted">{o.warnings.join(" ")}</p> : null}
                  </div>
                ))}
                <SubmitButton className="w-full" pendingLabel="Creating…" disabled={!filmIds.length}>
                  Create estimate
                </SubmitButton>
                <p className="text-xs text-muted">Saved as a draft. Review it, then send by email or text.</p>
              </CardBody>
            </Card>
          </aside>
        </div>
      )}
    </ActionForm>
  );
}
