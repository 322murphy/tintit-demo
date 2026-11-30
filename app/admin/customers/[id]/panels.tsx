"use client";

import { useState } from "react";
import { Merge } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Input, Select, Textarea, Checkbox } from "@/components/ui/field";
import { Alert } from "@/components/ui/primitives";
import { CustomerPicker } from "@/components/crm/customer-picker";
import { ConfirmSubmitButton } from "@/components/crm/confirm-submit";
import type { CustomerOption } from "@/components/crm/types";
import { addCustomerNote, addVehicle, mergeCustomer, updateConsent, uploadCustomerFile } from "../actions";

export function MergeForm({ targetId, targetName, onDone }: { targetId: string; targetName: string; onDone?: () => void }) {
  const [source, setSource] = useState<CustomerOption | null>(null);
  return (
    <ActionForm action={mergeCustomer} onSuccess={onDone}>
      {(state) => (
        <div className="space-y-4">
          <input type="hidden" name="targetId" value={targetId} />
          <CustomerPicker name="sourceId" label="Duplicate record to merge in" excludeId={targetId} onSelect={setSource} required error={fieldError(state, "sourceId")} />
          {source ? (
            <Alert tone="warning" title={`Merge ${source.name} into ${targetName}?`}>
              Every vehicle, property, lead, estimate, job, invoice, payment, warranty, conversation and note on {source.name} moves to {targetName}. Missing email/phone are copied over, tags are combined, and {source.name} is archived. This cannot be undone.
            </Alert>
          ) : (
            <p className="text-sm text-muted">Search for the duplicate record. {targetName} is kept.</p>
          )}
          <ConfirmSubmitButton variant="danger" disabled={!source} pendingLabel="Merging…" message={source ? `Merge ${source.name} into ${targetName}? This cannot be undone.` : "Choose a record first."}>
            Merge into this profile
          </ConfirmSubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function MergeDialog({ targetId, targetName }: { targetId: string; targetName: string }) {
  return (
    <Dialog
      title="Merge a duplicate into this profile"
      description={`${targetName} is kept; the other record's history moves here.`}
      trigger={
        <>
          <Merge className="size-4" aria-hidden /> Merge duplicate
        </>
      }
    >
      {(close) => <MergeForm targetId={targetId} targetName={targetName} onDone={close} />}
    </Dialog>
  );
}

export function FileUploadForm({ customerId }: { customerId: string }) {
  return (
    <ActionForm action={uploadCustomerFile} resetOnSuccess successMessage="File uploaded.">
      {(state) => (
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
          <input type="hidden" name="customerId" value={customerId} />
          <Input label="File" name="file" type="file" accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" required error={fieldError(state, "file")} hint="JPG, PNG, WEBP, HEIC or PDF · 10 MB max" />
          <Input label="Caption" name="caption" placeholder="e.g. Signed fleet agreement" maxLength={200} />
          <Select
            label="Visibility"
            name="visibility"
            defaultValue="internal"
            options={[
              { value: "internal", label: "Staff only" },
              { value: "customer", label: "Customer portal" },
            ]}
          />
          <SubmitButton size="md" pendingLabel="Uploading…">
            Upload
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function NoteForm({ customerId }: { customerId: string }) {
  return (
    <ActionForm action={addCustomerNote} resetOnSuccess successMessage="Note added.">
      <input type="hidden" name="customerId" value={customerId} />
      <Textarea name="body" label="Note" placeholder="Visible to staff only" required />
      <SubmitButton size="sm" className="mt-3">
        Save note
      </SubmitButton>
    </ActionForm>
  );
}

export function ConsentForm({ customerId, marketingEmail, marketingSms, smsOptOut, disabled }: { customerId: string; marketingEmail: boolean; marketingSms: boolean; smsOptOut: boolean; disabled: boolean }) {
  return (
    <ActionForm action={updateConsent}>
      <input type="hidden" name="customerId" value={customerId} />
      <div className="space-y-3">
        <Checkbox name="marketingEmail" label="Marketing email" hint="Promotions and newsletters" defaultChecked={marketingEmail} disabled={disabled} />
        <Checkbox name="marketingSms" label="Marketing text messages" hint="Requires express consent" defaultChecked={marketingSms} disabled={disabled} />
        <Checkbox name="smsOptOut" label="Opted out of all SMS (STOP)" hint="Blocks every text message" defaultChecked={smsOptOut} disabled={disabled} />
      </div>
      {!disabled ? (
        <SubmitButton size="sm" variant="outline" className="mt-4">
          Save preferences
        </SubmitButton>
      ) : null}
    </ActionForm>
  );
}

export function VehicleForm({ customerId, classes }: { customerId: string; classes: { id: string; name: string }[] }) {
  return (
    <ActionForm action={addVehicle} resetOnSuccess successMessage="Vehicle added.">
      {(state) => (
        <div className="grid gap-3 sm:grid-cols-3">
          <input type="hidden" name="customerId" value={customerId} />
          <Input label="Year" name="year" inputMode="numeric" error={fieldError(state, "year")} />
          <Input label="Make" name="make" required error={fieldError(state, "make")} />
          <Input label="Model" name="model" required error={fieldError(state, "model")} />
          <Input label="Trim" name="trim" />
          <Select label="Vehicle class" name="vehicleClassId" placeholder="Auto-detect" options={classes.map((c) => ({ value: c.id, label: c.name }))} />
          <Input label="Color" name="color" />
          <Input label="VIN" name="vin" maxLength={17} error={fieldError(state, "vin")} wrapperClassName="sm:col-span-2" />
          <Input label="Plate" name="plate" />
          <Input label="Unit / stock #" name="unitNumber" />
          <Input label="Existing tint" name="existingTint" wrapperClassName="sm:col-span-2" />
          <div className="sm:col-span-3">
            <SubmitButton size="sm">Add vehicle</SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}
