"use client";

import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/field";
import { CustomerPicker } from "@/components/crm/customer-picker";
import { addVehicle } from "../customers/actions";
import { reassignVehicle, updateVehicle } from "./actions";
import type { vehicles } from "@/lib/db/schema";
import { Plus, Repeat } from "lucide-react";

type Vehicle = typeof vehicles.$inferSelect;
type Opt = { id: string; name: string };

export function VehicleEditForm({ vehicle, classes }: { vehicle: Vehicle; classes: Opt[] }) {
  return (
    <ActionForm action={updateVehicle} successMessage="Vehicle saved.">
      {(state) => (
        <div className="grid gap-3 sm:grid-cols-3">
          <input type="hidden" name="id" value={vehicle.id} />
          <Input label="Year" name="year" inputMode="numeric" defaultValue={vehicle.year ?? ""} error={fieldError(state, "year")} />
          <Input label="Make" name="make" required defaultValue={vehicle.make} error={fieldError(state, "make")} />
          <Input label="Model" name="model" required defaultValue={vehicle.model} error={fieldError(state, "model")} />
          <Input label="Trim" name="trim" defaultValue={vehicle.trim ?? ""} />
          <Input label="Body style" name="bodyStyle" defaultValue={vehicle.bodyStyle ?? ""} />
          <Select label="Vehicle class" name="vehicleClassId" placeholder="Unclassified" defaultValue={vehicle.vehicleClassId ?? ""} options={classes.map((c) => ({ value: c.id, label: c.name }))} error={fieldError(state, "vehicleClassId")} />
          <Input label="Doors" name="doors" inputMode="numeric" defaultValue={vehicle.doors ?? ""} />
          <Input label="Color" name="color" defaultValue={vehicle.color ?? ""} />
          <Input label="Unit / stock #" name="unitNumber" defaultValue={vehicle.unitNumber ?? ""} />
          <Input label="VIN" name="vin" maxLength={17} defaultValue={vehicle.vin ?? ""} error={fieldError(state, "vin")} wrapperClassName="sm:col-span-2" className="font-mono uppercase" />
          <Input label="Plate" name="plate" maxLength={12} defaultValue={vehicle.plate ?? ""} className="uppercase" />
          <Input label="Existing tint" name="existingTint" defaultValue={vehicle.existingTint ?? ""} wrapperClassName="sm:col-span-3" />
          <Textarea label="Notes" name="notes" defaultValue={vehicle.notes ?? ""} wrapperClassName="sm:col-span-3" />
          <div className="sm:col-span-3">
            <SubmitButton pendingLabel="Saving…">Save vehicle</SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}

export function ReassignDialog({ vehicleId, currentOwnerId }: { vehicleId: string; currentOwnerId: string | null }) {
  return (
    <Dialog
      title="Reassign owner"
      description="Moves this vehicle (and its future work) to another customer. Past jobs, invoices and warranties keep their original customer."
      trigger={
        <>
          <Repeat className="size-4" aria-hidden /> Reassign owner
        </>
      }
    >
      {(close) => (
        <ActionForm action={reassignVehicle} onSuccess={close}>
          {(state) => (
            <div className="space-y-4">
              <input type="hidden" name="id" value={vehicleId} />
              <CustomerPicker name="customerId" label="New owner" excludeId={currentOwnerId ?? undefined} required error={fieldError(state, "customerId")} />
              <Input label="Reason" name="reason" placeholder="e.g. Vehicle sold, fleet transfer" maxLength={300} />
              <SubmitButton pendingLabel="Reassigning…">Reassign vehicle</SubmitButton>
            </div>
          )}
        </ActionForm>
      )}
    </Dialog>
  );
}

export function NewVehicleDialog({ classes }: { classes: Opt[] }) {
  return (
    <Dialog
      size="lg"
      title="Add vehicle"
      triggerVariant="primary"
      trigger={
        <>
          <Plus className="size-4" aria-hidden /> Add vehicle
        </>
      }
    >
      <ActionForm action={addVehicle} redirectTo={(s) => (s.data?.id ? `/admin/vehicles/${String(s.data.id)}` : undefined)}>
        {(state) => (
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-3">
              <CustomerPicker name="customerId" label="Owner" required error={fieldError(state, "customerId")} />
            </div>
            <Input label="Year" name="year" inputMode="numeric" error={fieldError(state, "year")} />
            <Input label="Make" name="make" required error={fieldError(state, "make")} />
            <Input label="Model" name="model" required error={fieldError(state, "model")} />
            <Input label="Trim" name="trim" />
            <Select label="Vehicle class" name="vehicleClassId" placeholder="Auto-detect" options={classes.map((c) => ({ value: c.id, label: c.name }))} />
            <Input label="Color" name="color" />
            <Input label="VIN" name="vin" maxLength={17} error={fieldError(state, "vin")} wrapperClassName="sm:col-span-2" className="font-mono uppercase" />
            <Input label="Plate" name="plate" className="uppercase" />
            <Input label="Unit / stock #" name="unitNumber" />
            <div className="sm:col-span-3">
              <SubmitButton pendingLabel="Adding…">Add vehicle</SubmitButton>
            </div>
          </div>
        )}
      </ActionForm>
    </Dialog>
  );
}
