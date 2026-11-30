"use client";

import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/field";
import type { fleetAccounts } from "@/lib/db/schema";
import { saveFleetAccount } from "./actions";

type Account = typeof fleetAccounts.$inferSelect;

export function FleetForm({ account, locations }: { account?: Account; locations: { id: string; name: string }[] }) {
  return (
    <ActionForm action={saveFleetAccount} redirectTo={(s) => (!account && s.data?.id ? `/admin/fleet/${String(s.data.id)}` : undefined)} successMessage="Saved.">
      {(state) => (
        <div className="space-y-5">
          {account ? <input type="hidden" name="id" value={account.id} /> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Account name" name="name" required defaultValue={account?.name ?? ""} error={fieldError(state, "name")} wrapperClassName="sm:col-span-2" />
            <Select
              label="Type"
              name="type"
              defaultValue={account?.type ?? "dealership"}
              options={[
                { value: "dealership", label: "Dealership" },
                { value: "fleet", label: "Fleet" },
              ]}
            />
            <Select
              label="Status"
              name="status"
              defaultValue={account?.status ?? "active"}
              options={[
                { value: "active", label: "Active" },
                { value: "on_hold", label: "On hold" },
                { value: "closed", label: "Closed" },
              ]}
            />
            <Input label="Billing email" name="billingEmail" type="email" defaultValue={account?.billingEmail ?? ""} error={fieldError(state, "billingEmail")} />
            <Input label="Phone" name="phone" type="tel" defaultValue={account?.phone ?? ""} />
            <Select label="Servicing location" name="locationId" defaultValue={account?.locationId ?? ""} placeholder="Any location" options={locations.map((l) => ({ value: l.id, label: l.name }))} />
          </div>
          <fieldset className="grid gap-4 sm:grid-cols-4">
            <legend className="mb-2 text-sm font-semibold">Billing address</legend>
            <Input wrapperClassName="sm:col-span-2" label="Street" name="line1" defaultValue={account?.billingAddress.line1 ?? ""} />
            <Input label="City" name="city" defaultValue={account?.billingAddress.city ?? ""} />
            <div className="grid grid-cols-2 gap-2">
              <Input label="State" name="state" defaultValue={account?.billingAddress.state ?? ""} />
              <Input label="ZIP" name="postalCode" defaultValue={account?.billingAddress.postalCode ?? ""} />
            </div>
          </fieldset>
          <fieldset className="grid gap-4 sm:grid-cols-3">
            <legend className="mb-2 text-sm font-semibold">Terms & pricing</legend>
            <Input label="Payment terms (days)" name="paymentTermsDays" type="number" min={0} max={180} defaultValue={account?.paymentTermsDays ?? 30} error={fieldError(state, "paymentTermsDays")} hint="0 = due on receipt" />
            <Input label="Credit limit ($)" name="creditLimit" inputMode="decimal" defaultValue={account ? (account.creditLimitCents / 100).toFixed(2) : "0.00"} error={fieldError(state, "creditLimit")} />
            <Input label="Account discount (%)" name="discountPercent" inputMode="decimal" defaultValue={account ? String(account.discountBps / 100) : "0"} error={fieldError(state, "discountPercent")} hint="Applies to film lines without a price override" />
            <Checkbox name="poRequired" label="PO number required on invoices" defaultChecked={account?.poRequired} className="sm:col-span-3" />
          </fieldset>
          <Textarea label="Notes" name="notes" defaultValue={account?.notes ?? ""} />
          <SubmitButton pendingLabel="Saving…">{account ? "Save account" : "Create account"}</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}
