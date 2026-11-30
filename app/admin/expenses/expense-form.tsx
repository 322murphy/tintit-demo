"use client";

import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { ConfirmSubmit } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/field";
import { deleteExpenseAction, saveCategoryAction, saveExpenseAction, toggleCategoryAction } from "./actions";

type Expense = { id: string; categoryId: string; locationId: string | null; vendor: string | null; description: string; amountCents: number; incurredOn: string; paymentMethod: string | null; recurrence: string; jobNumber: string | null; receiptName: string | null };

export function ExpenseForm({ expense, categories, locations, today }: { expense?: Expense; categories: { id: string; name: string }[]; locations: { id: string; name: string }[]; today: string }) {
  return (
    <ActionForm action={saveExpenseAction} resetOnSuccess={!expense} successMessage={expense ? "Saved." : "Expense recorded."} redirectTo={expense ? undefined : "/admin/expenses"}>
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-2">
          {expense ? <input type="hidden" name="id" value={expense.id} /> : null}
          <Select label="Category" name="categoryId" required defaultValue={expense?.categoryId ?? ""} placeholder="Choose…" options={categories.map((c) => ({ value: c.id, label: c.name }))} error={fieldError(state, "categoryId")} />
          <Select label="Location" name="locationId" defaultValue={expense?.locationId ?? ""} placeholder="Company-wide (unallocated)" options={locations.map((l) => ({ value: l.id, label: l.name }))} />
          <Input label="Vendor / payee" name="vendor" defaultValue={expense?.vendor ?? ""} />
          <Input label="Amount" name="amount" inputMode="decimal" required defaultValue={expense ? (expense.amountCents / 100).toFixed(2) : ""} placeholder="0.00" error={fieldError(state, "amount")} />
          <Input label="Description" name="description" required defaultValue={expense?.description ?? ""} wrapperClassName="sm:col-span-2" error={fieldError(state, "description")} />
          <Input label="Date" name="incurredOn" type="date" required defaultValue={expense?.incurredOn ?? today} error={fieldError(state, "incurredOn")} />
          <Select
            label="Payment method"
            name="paymentMethod"
            defaultValue={expense?.paymentMethod ?? ""}
            placeholder="—"
            options={["Company card", "Bank transfer / ACH", "Check", "Cash", "Auto-debit", "Other"].map((m) => ({ value: m, label: m }))}
          />
          <Select
            label="Recurrence"
            name="recurrence"
            defaultValue={expense?.recurrence ?? "none"}
            options={[
              { value: "none", label: "One-time" },
              { value: "monthly", label: "Monthly" },
              { value: "quarterly", label: "Quarterly" },
              { value: "yearly", label: "Yearly" },
            ]}
            hint="Label only — recurring expenses are not auto-created"
          />
          <Input label="Related job #" name="jobNumber" placeholder="e.g. JOB-1012" defaultValue={expense?.jobNumber ?? ""} error={fieldError(state, "jobNumber")} />
          <Input label={expense?.receiptName ? `Replace receipt (current: ${expense.receiptName})` : "Receipt (image or PDF)"} name="receipt" type="file" accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" wrapperClassName="sm:col-span-2" hint="Max 10 MB. Stored privately." />
          <div className="sm:col-span-2">
            <SubmitButton pendingLabel="Saving…">{expense ? "Save changes" : "Record expense"}</SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}

export function DeleteExpense({ id }: { id: string }) {
  return (
    <ActionForm action={deleteExpenseAction} redirectTo="/admin/expenses">
      <input type="hidden" name="id" value={id} />
      <ConfirmSubmit message="Delete this expense permanently? This is recorded in the audit log.">Delete expense</ConfirmSubmit>
    </ActionForm>
  );
}

export function CategoryForm({ id, name }: { id?: string; name?: string }) {
  return (
    <ActionForm action={saveCategoryAction} resetOnSuccess={!id} className="flex items-start gap-2">
      {(state) => (
        <>
          {id ? <input type="hidden" name="id" value={id} /> : null}
          <Input name="name" aria-label={id ? `Rename ${name}` : "New category name"} defaultValue={name ?? ""} placeholder="New category" required error={fieldError(state, "name")} wrapperClassName="flex-1" />
          <SubmitButton size="md" variant={id ? "outline" : "primary"}>
            {id ? "Rename" : "Add"}
          </SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

export function ToggleCategory({ id, active }: { id: string; active: boolean }) {
  return (
    <ActionForm action={toggleCategoryAction} showStatus={false}>
      <input type="hidden" name="id" value={id} />
      <SubmitButton size="sm" variant="ghost">
        {active ? "Deactivate" : "Reactivate"}
      </SubmitButton>
    </ActionForm>
  );
}
