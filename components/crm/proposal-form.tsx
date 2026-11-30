"use client";

import { useState } from "react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Input, Select, Textarea } from "@/components/ui/field";
import { Alert } from "@/components/ui/primitives";
import { createArchitecturalProposal } from "@/app/admin/estimates/actions";
import { cn } from "@/lib/utils";

export type ProposalFilm = { id: string; name: string; technology: string; warranty: string | null };
export type ProposalProperty = { id: string; name: string; windows: number; sqft: number };

/**
 * Architectural proposal builder: choose films (each becomes an option), the
 * recommended one, travel distance and the servicing location.
 */
export function ProposalForm({
  customerId,
  properties,
  defaultPropertyId,
  films,
  locations,
  defaultLocationId,
  leadId,
}: {
  customerId: string;
  properties: ProposalProperty[];
  defaultPropertyId?: string | null;
  films: ProposalFilm[];
  locations: { id: string; name: string }[];
  defaultLocationId?: string | null;
  leadId?: string | null;
}) {
  const [picked, setPicked] = useState<string[]>(films.slice(0, 2).map((f) => f.id));
  const [rec, setRec] = useState<string>(films[0]?.id ?? "");
  const [propertyId, setPropertyId] = useState<string>(defaultPropertyId ?? properties.find((p) => p.windows > 0)?.id ?? "");
  const property = properties.find((p) => p.id === propertyId);
  const toggle = (id: string) => {
    setPicked((p) => {
      const next = p.includes(id) ? p.filter((x) => x !== id) : [...p, id];
      if (!next.includes(rec)) setRec(next[0] ?? "");
      return next;
    });
  };
  if (!films.length) return <Alert tone="warning">No active architectural films. Add one in Settings → Catalog before building a proposal.</Alert>;

  return (
    <ActionForm action={createArchitecturalProposal} redirectTo={(s) => (s.data?.id ? `/admin/estimates/${String(s.data.id)}` : undefined)}>
      {(state) => (
        <div className="space-y-5">
          <input type="hidden" name="customerId" value={customerId} />
          {leadId ? <input type="hidden" name="leadId" value={leadId} /> : null}
          {properties.length > 1 || !defaultPropertyId ? (
            <Select
              label="Property"
              name="propertyId"
              required
              value={propertyId}
              onChange={(e) => setPropertyId(e.target.value)}
              placeholder="Choose a property"
              options={properties.map((p) => ({ value: p.id, label: `${p.name} — ${p.windows ? `${p.windows} windows · ${p.sqft.toFixed(0)} sq ft` : "no measurements"}`, disabled: p.windows === 0 }))}
              error={fieldError(state, "propertyId")}
            />
          ) : (
            <input type="hidden" name="propertyId" value={propertyId} />
          )}
          {property && property.windows === 0 ? <Alert tone="warning">Record window measurements for this property first.</Alert> : null}
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Films to quote (one option each)</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {films.map((f) => (
                <label key={f.id} className={cn("flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm", picked.includes(f.id) ? "border-brand bg-brand/5" : "border-border")}>
                  <input type="checkbox" name="filmIds[]" value={f.id} checked={picked.includes(f.id)} onChange={() => toggle(f.id)} className="mt-0.5 size-4 accent-[var(--brand)]" />
                  <span>
                    <span className="block font-medium">{f.name}</span>
                    <span className="block text-xs text-muted">
                      {f.technology}
                      {f.warranty ? ` · ${f.warranty}` : ""}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {fieldError(state, "filmIds") ? <p className="mt-1 text-xs text-danger">{fieldError(state, "filmIds")}</p> : null}
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-3">
            <Select label="Recommended film" name="recommendedFilmId" value={rec} onChange={(e) => setRec(e.target.value)} options={films.filter((f) => picked.includes(f.id)).map((f) => ({ value: f.id, label: f.name }))} />
            <Input label="Travel distance (miles, one way)" name="travelMiles" type="number" min={0} max={500} step="1" defaultValue={0} error={fieldError(state, "travelMiles")} />
            <Select label="Servicing location" name="locationId" required defaultValue={defaultLocationId ?? locations[0]?.id ?? ""} options={locations.map((l) => ({ value: l.id, label: l.name }))} error={fieldError(state, "locationId")} />
          </div>
          <Textarea label="Notes for the customer" name="notesCustomer" rows={2} placeholder="Shown on the proposal" />
          <SubmitButton pendingLabel="Pricing…" disabled={!picked.length || !property || property.windows === 0}>
            Create proposal
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}
