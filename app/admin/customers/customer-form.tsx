"use client";

import Link from "next/link";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Input, Select, Textarea, Checkbox } from "@/components/ui/field";
import { saveCustomer } from "./actions";
import type { customers } from "@/lib/db/schema";

import { CUSTOMER_TYPES } from "@/lib/catalog/labels";

type Customer = typeof customers.$inferSelect;

export function CustomerForm({ customer, locations, staff }: { customer?: Customer; locations: { id: string; name: string }[]; staff: { id: string; name: string }[] }) {
  return (
    <ActionForm action={saveCustomer} redirectTo={(s) => (!customer && s.data?.id ? `/admin/customers/${s.data.id}` : undefined)} successMessage="Saved.">
      {(state) => (
        <div className="space-y-5">
          {customer ? <input type="hidden" name="id" value={customer.id} /> : null}
          {state.data?.duplicateId ? (
            <p className="text-sm">
              <Link className="font-medium underline" href={`/admin/customers/${String(state.data.duplicateId)}`}>
                Open the existing customer →
              </Link>
            </p>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Customer type" name="type" options={CUSTOMER_TYPES} defaultValue={customer?.type ?? "individual"} />
            <Input label="Company" name="companyName" defaultValue={customer?.companyName ?? ""} error={fieldError(state, "companyName")} />
            <Input label="First name" name="firstName" defaultValue={customer?.firstName ?? ""} error={fieldError(state, "firstName")} autoComplete="off" />
            <Input label="Last name" name="lastName" defaultValue={customer?.lastName ?? ""} error={fieldError(state, "lastName")} autoComplete="off" />
            <Input label="Email" name="email" type="email" defaultValue={customer?.email ?? ""} error={fieldError(state, "email")} />
            <Input label="Mobile phone" name="phone" type="tel" defaultValue={customer?.phone ?? ""} error={fieldError(state, "phone")} />
            <Select
              label="Preferred contact"
              name="preferredContact"
              defaultValue={customer?.preferredContact ?? "sms"}
              options={[
                { value: "sms", label: "Text message" },
                { value: "email", label: "Email" },
                { value: "phone", label: "Phone call" },
              ]}
            />
            <Input label="Lead source" name="leadSource" defaultValue={customer?.leadSource ?? ""} placeholder="e.g. referral, google_ads" />
            <Select label="Home location" name="locationId" defaultValue={customer?.locationId ?? ""} placeholder="—" options={locations.map((l) => ({ value: l.id, label: l.name }))} />
            <Select label="Assigned to" name="assignedTo" defaultValue={customer?.assignedTo ?? ""} placeholder="Unassigned" options={staff.map((s) => ({ value: s.id, label: s.name }))} />
          </div>
          <fieldset className="grid gap-4 sm:grid-cols-4">
            <legend className="mb-2 text-sm font-semibold">Billing address</legend>
            <Input wrapperClassName="sm:col-span-2" label="Street" name="line1" defaultValue={customer?.billingAddress.line1 ?? ""} />
            <Input label="City" name="city" defaultValue={customer?.billingAddress.city ?? ""} />
            <div className="grid grid-cols-2 gap-2">
              <Input label="State" name="state" defaultValue={customer?.billingAddress.state ?? ""} />
              <Input label="ZIP" name="postalCode" defaultValue={customer?.billingAddress.postalCode ?? ""} />
            </div>
          </fieldset>
          <Input label="Tags" name="tags" hint="Comma separated" defaultValue={customer?.tags.join(", ") ?? ""} />
          <Textarea label="Internal notes" name="notes" defaultValue={customer?.notes ?? ""} />
          {state.data?.duplicateId ? <Checkbox name="allowDuplicate" label="Save anyway (not a duplicate)" /> : null}
          <div className="flex gap-2">
            <SubmitButton pendingLabel="Saving…">{customer ? "Save changes" : "Create customer"}</SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}
