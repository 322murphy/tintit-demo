"use client";

import { useState } from "react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Input, Select, Textarea } from "@/components/ui/field";
import { Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { LineItemsEditor } from "@/components/crm/line-items-editor";
import { createManualEstimateAction } from "../actions";

export function ManualBuilder({
  customerId,
  leadId,
  locations,
  defaultLocationId,
  vehicles,
  properties,
  defaultVehicleId,
  defaultPropertyId,
}: {
  customerId: string;
  leadId: string | null;
  locations: { id: string; name: string; taxRateBps: number }[];
  defaultLocationId: string | null;
  vehicles: { id: string; label: string }[];
  properties: { id: string; name: string }[];
  defaultVehicleId: string | null;
  defaultPropertyId: string | null;
}) {
  const [locationId, setLocationId] = useState(defaultLocationId ?? locations[0]?.id ?? "");
  const tax = locations.find((l) => l.id === locationId)?.taxRateBps ?? 0;
  return (
    <ActionForm action={createManualEstimateAction} redirectTo={(s) => (s.data?.id ? `/admin/estimates/${String(s.data.id)}` : undefined)}>
      {(state) => (
        <div className="space-y-6">
          <input type="hidden" name="customerId" value={customerId} />
          {leadId ? <input type="hidden" name="leadId" value={leadId} /> : null}
          <Card>
            <CardHeader title="Details" />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              <Input label="Title" name="title" required maxLength={200} placeholder="e.g. Storefront graphics removal + privacy film" error={fieldError(state, "title")} wrapperClassName="sm:col-span-2" />
              <Select label="Location" name="locationId" required value={locationId} onChange={(e) => setLocationId(e.target.value)} options={locations.map((l) => ({ value: l.id, label: `${l.name} (${(l.taxRateBps / 100).toFixed(2)}% tax)` }))} error={fieldError(state, "locationId")} />
              <div className="grid gap-4 sm:grid-cols-2">
                <Select label="Vehicle (optional)" name="vehicleId" defaultValue={defaultVehicleId ?? ""} placeholder="—" options={vehicles.map((v) => ({ value: v.id, label: v.label }))} error={fieldError(state, "vehicleId")} />
                <Select label="Property (optional)" name="propertyId" defaultValue={defaultPropertyId ?? ""} placeholder="—" options={properties.map((p) => ({ value: p.id, label: p.name }))} error={fieldError(state, "propertyId")} />
              </div>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Options & line items" description="Give the customer one or more options. Mark the one you recommend." />
            <CardBody>
              <LineItemsEditor taxRateBps={tax} error={fieldError(state, "options")} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Notes" />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              <Textarea label="Notes for the customer" name="notesCustomer" />
              <Textarea label="Internal notes" name="notesInternal" />
            </CardBody>
          </Card>
          <SubmitButton pendingLabel="Creating…">Create estimate</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}
