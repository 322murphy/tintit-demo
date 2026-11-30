"use client";

import { useState } from "react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Input, Select, Textarea } from "@/components/ui/field";
import { Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { CustomerPicker } from "@/components/crm/customer-picker";
import type { CustomerOption } from "@/components/crm/types";
import { CUSTOMER_TYPES, LEAD_SOURCES } from "@/lib/catalog/labels";
import { cn } from "@/lib/utils";
import { createLead } from "../actions";

const CATEGORIES = [
  { value: "automotive", label: "Automotive tint" },
  { value: "residential", label: "Residential window film" },
  { value: "commercial", label: "Commercial window film" },
  { value: "fleet", label: "Fleet / dealership" },
  { value: "other", label: "Other" },
];

export function LeadForm({ customer, locations, staff, defaultLocationId, currentUserId }: { customer: CustomerOption | null; locations: { id: string; name: string }[]; staff: { id: string; name: string }[]; defaultLocationId: string | null; currentUserId: string }) {
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [category, setCategory] = useState("automotive");
  return (
    <ActionForm action={createLead} redirectTo={(s) => (s.data?.id ? `/admin/leads/${String(s.data.id)}` : undefined)}>
      {(state) => (
        <div className="space-y-6">
          <input type="hidden" name="mode" value={mode} />
          <Card>
            <CardHeader title="Customer" />
            <CardBody className="space-y-4">
              <div className="inline-flex rounded-lg border border-border-strong p-0.5" role="radiogroup" aria-label="Customer">
                {(["existing", "new"] as const).map((m) => (
                  <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className={cn("h-8 rounded-md px-3 text-sm", mode === m ? "bg-surface-3 font-semibold" : "text-muted hover:text-fg")}>
                    {m === "existing" ? "Existing customer" : "New customer"}
                  </button>
                ))}
              </div>
              {mode === "existing" ? (
                <CustomerPicker name="customerId" defaultValue={customer} required error={fieldError(state, "customerId")} />
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input label="First name" name="firstName" error={fieldError(state, "firstName")} autoComplete="off" />
                  <Input label="Last name" name="lastName" autoComplete="off" />
                  <Input label="Company" name="companyName" />
                  <Select label="Customer type" name="customerType" defaultValue={category === "residential" ? "residential" : category === "commercial" ? "commercial" : category === "fleet" ? "fleet" : "individual"} key={category} options={CUSTOMER_TYPES} />
                  <Input label="Email" name="email" type="email" error={fieldError(state, "email")} />
                  <Input label="Mobile phone" name="phone" type="tel" error={fieldError(state, "phone")} />
                  <p className="text-xs text-muted sm:col-span-2">If the email or phone matches an existing customer, the lead is attached to that record instead of creating a duplicate.</p>
                </div>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Opportunity" />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              <Input label="Lead title" name="title" required maxLength={200} placeholder="e.g. 2024 Tahoe — full ceramic + windshield" error={fieldError(state, "title")} wrapperClassName="sm:col-span-2" />
              <Select label="Service" name="serviceCategory" value={category} onChange={(e) => setCategory(e.target.value)} options={CATEGORIES} />
              <Select label="Source" name="source" defaultValue="phone" options={LEAD_SOURCES} error={fieldError(state, "source")} />
              <Input label="Campaign (optional)" name="campaign" placeholder="e.g. summer-heat" />
              <Input label="Estimated value ($)" name="value" inputMode="decimal" placeholder="0.00" defaultValue="" error={fieldError(state, "value")} />
              <Select label="Location" name="locationId" defaultValue={defaultLocationId ?? ""} placeholder="—" options={locations.map((l) => ({ value: l.id, label: l.name }))} />
              <Select label="Assign to" name="assignedTo" defaultValue={currentUserId} placeholder="Unassigned (automation assigns)" options={staff.map((s) => ({ value: s.id, label: s.name }))} />
              <Input label="Next follow-up" name="nextFollowUpAt" type="datetime-local" error={fieldError(state, "nextFollowUpAt")} />
              <Textarea label="Notes" name="notes" wrapperClassName="sm:col-span-2" placeholder="What did they ask for? Vehicle, windows, timing, budget…" />
            </CardBody>
          </Card>
          <SubmitButton pendingLabel="Creating…">Create lead</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}
