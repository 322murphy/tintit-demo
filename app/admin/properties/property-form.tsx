"use client";

import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Input, Select, Textarea } from "@/components/ui/field";
import { CustomerPicker } from "@/components/crm/customer-picker";
import type { CustomerOption } from "@/components/crm/types";
import type { properties } from "@/lib/db/schema";
import { saveProperty } from "./actions";

type Property = typeof properties.$inferSelect;

export function PropertyForm({ property, customer }: { property?: Property; customer?: CustomerOption | null }) {
  return (
    <ActionForm action={saveProperty} redirectTo={(s) => (!property && s.data?.id ? `/admin/properties/${String(s.data.id)}` : undefined)} successMessage="Saved.">
      {(state) => (
        <div className="space-y-5">
          {property ? <input type="hidden" name="id" value={property.id} /> : null}
          {property ? <input type="hidden" name="customerId" value={property.customerId} /> : <CustomerPicker name="customerId" label="Customer" defaultValue={customer ?? null} required error={fieldError(state, "customerId")} />}
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Property name" name="name" required defaultValue={property?.name ?? ""} placeholder="e.g. Whitfield residence, Main office" error={fieldError(state, "name")} />
            <Select
              label="Type"
              name="kind"
              defaultValue={property?.kind ?? "residential"}
              options={[
                { value: "residential", label: "Residential" },
                { value: "commercial", label: "Commercial" },
              ]}
            />
          </div>
          <fieldset className="grid gap-4 sm:grid-cols-4">
            <legend className="mb-2 text-sm font-semibold">Address</legend>
            <Input wrapperClassName="sm:col-span-2" label="Street" name="addressLine1" defaultValue={property?.addressLine1 ?? ""} />
            <Input label="City" name="city" defaultValue={property?.city ?? ""} />
            <div className="grid grid-cols-2 gap-2">
              <Input label="State" name="state" defaultValue={property?.state ?? ""} />
              <Input label="ZIP" name="postalCode" defaultValue={property?.postalCode ?? ""} />
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Buildings" name="buildings" type="number" min={1} defaultValue={property?.buildings ?? 1} error={fieldError(state, "buildings")} />
            <Input label="Floors" name="floors" type="number" min={1} defaultValue={property?.floors ?? 1} error={fieldError(state, "floors")} />
          </div>
          <Textarea label="Access notes" name="accessNotes" defaultValue={property?.accessNotes ?? ""} placeholder="Gate codes, parking, after-hours only, pets, alarm…" />
          <Textarea label="Internal notes" name="notes" defaultValue={property?.notes ?? ""} />
          <SubmitButton pendingLabel="Saving…">{property ? "Save property" : "Create property"}</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}
