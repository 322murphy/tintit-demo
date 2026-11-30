"use client";

import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Checkbox, Input, Textarea } from "@/components/ui/field";
import type { suppliers } from "@/lib/db/schema";
import { saveSupplierAction } from "./actions";

type Supplier = typeof suppliers.$inferSelect;

export function SupplierForm({ supplier }: { supplier?: Supplier }) {
  return (
    <ActionForm action={saveSupplierAction} redirectTo={(s) => (!supplier && s.data?.id ? `/admin/suppliers/${String(s.data.id)}` : undefined)} successMessage="Saved.">
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-2">
          {supplier ? <input type="hidden" name="id" value={supplier.id} /> : null}
          <Input wrapperClassName="sm:col-span-2" name="name" label="Supplier name" required defaultValue={supplier?.name} error={fieldError(state, "name")} />
          <Input name="contactName" label="Contact" defaultValue={supplier?.contactName ?? ""} />
          <Input name="email" type="email" label="Order email" defaultValue={supplier?.email ?? ""} error={fieldError(state, "email")} hint="Purchase orders can be emailed here" />
          <Input name="phone" type="tel" label="Phone" defaultValue={supplier?.phone ?? ""} />
          <Input name="website" label="Website" defaultValue={supplier?.website ?? ""} placeholder="https://" />
          <Input name="paymentTerms" label="Payment terms" defaultValue={supplier?.paymentTerms ?? ""} placeholder="Net 30" />
          <div className="grid grid-cols-2 gap-3">
            <Input name="leadTimeDays" type="number" min={0} max={365} label="Lead time (days)" defaultValue={supplier?.leadTimeDays ?? 5} error={fieldError(state, "leadTimeDays")} />
            <Input name="minOrder" inputMode="decimal" label="Minimum order ($)" defaultValue={supplier ? (supplier.minOrderCents / 100).toFixed(2) : ""} error={fieldError(state, "minOrder")} />
          </div>
          <Textarea wrapperClassName="sm:col-span-2" name="notes" label="Notes" defaultValue={supplier?.notes ?? ""} rows={3} />
          {supplier ? <Checkbox name="isActive" label="Active" hint="Inactive suppliers are hidden when creating purchase orders." defaultChecked={supplier.isActive} /> : null}
          <div className="sm:col-span-2">
            <SubmitButton pendingLabel="Saving…">{supplier ? "Save supplier" : "Create supplier"}</SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}
