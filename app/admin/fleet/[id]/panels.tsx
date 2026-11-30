"use client";

import Link from "next/link";
import { useState } from "react";
import { KeyRound, Plus, Receipt, Trash2, UserPlus } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/field";
import { Alert } from "@/components/ui/primitives";
import { CustomerPicker } from "@/components/crm/customer-picker";
import { ConfirmSubmitButton } from "@/components/crm/confirm-submit";
import { CopyField } from "@/components/crm/copy-button";
import { COVERAGE } from "@/lib/catalog/coverage";
import { cn } from "@/lib/utils";
import { addFleetContact, addFleetVehicle, createPartnerUser, createStatement, deletePriceOverride, removeFleetContact, resetPartnerPassword, savePriceOverride, setPartnerUserActive } from "../actions";

type Opt = { id: string; name: string };

export function AddContactDialog({ accountId }: { accountId: string }) {
  const [mode, setMode] = useState<"new" | "existing">("new");
  return (
    <Dialog
      title="Add contact"
      description="Contacts receive statements and can be given partner portal access."
      triggerVariant="primary"
      trigger={
        <>
          <UserPlus className="size-4" aria-hidden /> Add contact
        </>
      }
    >
      {(close) => (
        <ActionForm action={addFleetContact} onSuccess={close}>
          {(state) => (
            <div className="space-y-4">
              <input type="hidden" name="accountId" value={accountId} />
              <input type="hidden" name="mode" value={mode} />
              <div className="inline-flex rounded-lg border border-border-strong p-0.5" role="radiogroup" aria-label="Contact source">
                {(["new", "existing"] as const).map((m) => (
                  <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className={cn("h-8 rounded-md px-3 text-sm", mode === m ? "bg-surface-3 font-semibold" : "text-muted hover:text-fg")}>
                    {m === "new" ? "New person" : "Existing customer"}
                  </button>
                ))}
              </div>
              {mode === "existing" ? (
                <CustomerPicker name="customerId" required error={fieldError(state, "customerId")} />
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input label="First name" name="firstName" error={fieldError(state, "firstName")} />
                  <Input label="Last name" name="lastName" />
                  <Input label="Email" name="email" type="email" error={fieldError(state, "email")} />
                  <Input label="Phone" name="phone" type="tel" />
                </div>
              )}
              <SubmitButton pendingLabel="Adding…">Add contact</SubmitButton>
            </div>
          )}
        </ActionForm>
      )}
    </Dialog>
  );
}

export function RemoveContactButton({ accountId, customerId, name }: { accountId: string; customerId: string; name: string }) {
  return (
    <ActionForm action={removeFleetContact} showStatus={false}>
      <input type="hidden" name="accountId" value={accountId} />
      <input type="hidden" name="customerId" value={customerId} />
      <ConfirmSubmitButton variant="ghost" size="xs" message={`Remove ${name} from this account? Their customer record stays.`}>
        Remove
      </ConfirmSubmitButton>
    </ActionForm>
  );
}

export function AddFleetVehicleDialog({ accountId, contacts, classes }: { accountId: string; contacts: Opt[]; classes: Opt[] }) {
  return (
    <Dialog
      size="lg"
      title="Add account vehicle"
      triggerVariant="primary"
      trigger={
        <>
          <Plus className="size-4" aria-hidden /> Add vehicle
        </>
      }
    >
      {(close) => (
        <ActionForm action={addFleetVehicle} onSuccess={close}>
          {(state) => (
            <div className="grid gap-3 sm:grid-cols-3">
              <input type="hidden" name="accountId" value={accountId} />
              <Input label="Unit / stock #" name="unitNumber" error={fieldError(state, "unitNumber")} />
              <Input label="Year" name="year" inputMode="numeric" error={fieldError(state, "year")} />
              <Select label="Vehicle class" name="vehicleClassId" placeholder="—" options={classes.map((c) => ({ value: c.id, label: c.name }))} />
              <Input label="Make" name="make" required error={fieldError(state, "make")} />
              <Input label="Model" name="model" required error={fieldError(state, "model")} />
              <Input label="Color" name="color" />
              <Input label="VIN" name="vin" maxLength={17} className="font-mono uppercase" wrapperClassName="sm:col-span-2" error={fieldError(state, "vin")} />
              <Input label="Plate" name="plate" className="uppercase" />
              <Select label="Contact / driver" name="customerId" placeholder="—" options={contacts.map((c) => ({ value: c.id, label: c.name }))} wrapperClassName="sm:col-span-3" error={fieldError(state, "customerId")} />
              <div className="sm:col-span-3">
                <SubmitButton pendingLabel="Adding…">Add vehicle</SubmitButton>
              </div>
            </div>
          )}
        </ActionForm>
      )}
    </Dialog>
  );
}

export function PriceOverrideForm({ accountId, classes }: { accountId: string; classes: Opt[] }) {
  return (
    <ActionForm action={savePriceOverride} resetOnSuccess>
      {(state) => (
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_140px_auto] sm:items-end">
          <input type="hidden" name="accountId" value={accountId} />
          <Select label="Vehicle class" name="vehicleClassId" required placeholder="Choose" options={classes.map((c) => ({ value: c.id, label: c.name }))} error={fieldError(state, "vehicleClassId")} />
          <Select label="Coverage" name="coverageKey" required placeholder="Choose" options={COVERAGE.map((c) => ({ value: c.key, label: c.label }))} error={fieldError(state, "coverageKey")} />
          <Input label="Account price ($)" name="price" inputMode="decimal" required placeholder="75.00" error={fieldError(state, "price")} />
          <SubmitButton size="md">Save override</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function DeleteOverrideButton({ accountId, id }: { accountId: string; id: string }) {
  return (
    <ActionForm action={deletePriceOverride} showStatus={false}>
      <input type="hidden" name="accountId" value={accountId} />
      <input type="hidden" name="id" value={id} />
      <ConfirmSubmitButton variant="ghost" size="xs" message="Remove this price override? Retail pricing (minus the account discount) will apply.">
        <Trash2 className="size-3.5 text-danger" aria-hidden />
        <span className="sr-only">Remove override</span>
      </ConfirmSubmitButton>
    </ActionForm>
  );
}

export function StatementForm({ accountId, poRequired, unbilled }: { accountId: string; poRequired: boolean; unbilled: number }) {
  return (
    <ActionForm action={createStatement}>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="accountId" value={accountId} />
          <div className="flex flex-wrap items-end gap-3">
            <Input label={`PO number${poRequired ? " (required)" : ""}`} name="poNumber" required={poRequired} maxLength={60} error={fieldError(state, "poNumber")} wrapperClassName="min-w-[200px]" />
            <SubmitButton pendingLabel="Building statement…">
              <Receipt className="size-4" aria-hidden /> Create consolidated invoice
            </SubmitButton>
          </div>
          <p className="text-xs text-muted">{unbilled ? `${unbilled} completed job${unbilled === 1 ? "" : "s"} will be billed on one invoice with account terms.` : "There are no completed, uninvoiced jobs right now."}</p>
          {state.ok && state.data?.invoiceId ? (
            <Link href={`/admin/invoices/${String(state.data.invoiceId)}`} className="text-sm font-semibold underline">
              Open invoice {String(state.data.number)}
            </Link>
          ) : null}
        </div>
      )}
    </ActionForm>
  );
}

function OneTimePassword({ email, password }: { email: string; password: string }) {
  return (
    <Alert tone="warning" title="Temporary password — shown once">
      <p className="mb-2">Share it securely with {email}. It won&apos;t be shown again; issue a new one if it&apos;s lost.</p>
      <CopyField value={password} label="Password" />
      <p className="mt-2 text-xs">Portal sign-in: /partner/login</p>
    </Alert>
  );
}

export function PartnerUserForm({ accountId, contacts }: { accountId: string; contacts: (Opt & { email: string | null })[] }) {
  const [contact, setContact] = useState("");
  const chosen = contacts.find((c) => c.id === contact);
  return (
    <ActionForm action={createPartnerUser} resetOnSuccess>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="accountId" value={accountId} />
          <div className="grid gap-3 sm:grid-cols-3">
            <Select label="Link to contact" name="customerId" value={contact} onChange={(e) => setContact(e.target.value)} placeholder="—" options={contacts.map((c) => ({ value: c.id, label: c.name }))} error={fieldError(state, "customerId")} />
            <Input key={`n-${contact}`} label="Name" name="name" required defaultValue={chosen?.name ?? ""} error={fieldError(state, "name")} />
            <Input key={`e-${contact}`} label="Email" name="email" type="email" required defaultValue={chosen?.email ?? ""} error={fieldError(state, "email")} />
          </div>
          <SubmitButton size="sm" pendingLabel="Creating…">
            <KeyRound className="size-4" aria-hidden /> Create portal user
          </SubmitButton>
          {state.ok && typeof state.data?.password === "string" ? <OneTimePassword email={String(state.data.email)} password={state.data.password} /> : null}
        </div>
      )}
    </ActionForm>
  );
}

export function PartnerUserActions({ accountId, userId, active }: { accountId: string; userId: string; active: boolean }) {
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex gap-1">
        <ActionForm action={setPartnerUserActive} showStatus={false}>
          <input type="hidden" name="accountId" value={accountId} />
          <input type="hidden" name="userId" value={userId} />
          <input type="hidden" name="active" value={active ? "false" : "true"} />
          {active ? (
            <ConfirmSubmitButton variant="ghost" size="xs" message="Revoke portal access for this user? They'll be signed out immediately.">
              Deactivate
            </ConfirmSubmitButton>
          ) : (
            <SubmitButton variant="outline" size="xs">
              Reactivate
            </SubmitButton>
          )}
        </ActionForm>
        {active ? <ResetPassword accountId={accountId} userId={userId} /> : null}
      </div>
    </div>
  );
}

function ResetPassword({ accountId, userId }: { accountId: string; userId: string }) {
  return (
    <Dialog title="Issue a new temporary password" description="The old password stops working and existing sessions are signed out." triggerVariant="ghost" triggerSize="xs" trigger="Reset password">
      <ActionForm action={resetPartnerPassword} refresh={false}>
        {(state) => (
          <div className="space-y-3">
            <input type="hidden" name="accountId" value={accountId} />
            <input type="hidden" name="userId" value={userId} />
            {state.ok && typeof state.data?.password === "string" ? (
              <OneTimePassword email={String(state.data.email)} password={state.data.password} />
            ) : (
              <ConfirmSubmitButton variant="primary" message="Replace this user's password?">
                Generate new password
              </ConfirmSubmitButton>
            )}
          </div>
        )}
      </ActionForm>
    </Dialog>
  );
}
