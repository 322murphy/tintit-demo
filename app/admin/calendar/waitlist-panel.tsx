"use client";

import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Input } from "@/components/ui/field";
import { Dialog } from "@/components/ui/dialog";
import { StatusBadge } from "@/components/ui/primitives";
import { CustomerPicker } from "@/components/ops/customer-picker";
import { buttonClass } from "@/components/ui/button";
import { relativeTime } from "@/lib/dates";
import { addWaitlistAction, setWaitlistStatusAction } from "./actions";

type Entry = { id: string; customerId: string | null; customer: string; phone: string | null; service: string; preferredDates: string | null; notes: string | null; status: string; createdAt: string };

function StatusButton({ entryId, status, label, variant = "outline" }: { entryId: string; status: string; label: string; variant?: "outline" | "ghost" }) {
  return (
    <ActionForm action={setWaitlistStatusAction} showStatus={false}>
      <input type="hidden" name="entryId" value={entryId} />
      <input type="hidden" name="status" value={status} />
      <SubmitButton size="xs" variant={variant}>
        {label}
      </SubmitButton>
    </ActionForm>
  );
}

export function WaitlistPanel({ locationId, entries, canCreate, canUpdate }: { locationId: string; entries: Entry[]; canCreate: boolean; canUpdate: boolean }) {
  return (
    <div className="space-y-4">
      {canCreate ? (
        <Dialog trigger="Add to waitlist" title="Add to waitlist" description="We'll keep them on the list until you offer or book a slot.">
          {(close) => (
            <ActionForm action={addWaitlistAction} onSuccess={close} successMessage="Added.">
              {(state) => (
                <div className="space-y-3">
                  <input type="hidden" name="locationId" value={locationId} />
                  <CustomerPicker required error={fieldError(state, "customerId")} />
                  <Input name="service" label="Service" required placeholder="e.g. Full vehicle ceramic 20%" error={fieldError(state, "service")} />
                  <Input name="preferredDates" label="Preferred dates / times" placeholder="Weekday mornings, any Saturday" />
                  <Input name="notes" label="Notes" />
                  <SubmitButton pendingLabel="Adding…">Add to waitlist</SubmitButton>
                </div>
              )}
            </ActionForm>
          )}
        </Dialog>
      ) : null}
      {entries.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted">Nobody is waiting for an opening.</p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {entries.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  {e.customerId ? (
                    <a href={`/admin/customers/${e.customerId}`} className="hover:underline">
                      {e.customer}
                    </a>
                  ) : (
                    e.customer
                  )}
                  <span className="ml-2 text-muted">· {e.service}</span>
                </p>
                <p className="text-xs text-muted">{[e.phone, e.preferredDates, e.notes, `added ${relativeTime(e.createdAt)}`].filter(Boolean).join(" · ")}</p>
              </div>
              <StatusBadge status={e.status === "offered" ? "sent" : "pending"} label={e.status === "offered" ? "Offered" : "Waiting"} />
              {canUpdate ? (
                <div className="flex flex-wrap gap-1.5">
                  {e.status === "waiting" ? <StatusButton entryId={e.id} status="offered" label="Mark offered" /> : <StatusButton entryId={e.id} status="waiting" label="Back to waiting" />}
                  <StatusButton entryId={e.id} status="booked" label="Booked" />
                  <StatusButton entryId={e.id} status="removed" label="Remove" variant="ghost" />
                  {canCreate && e.customerId ? (
                    <a href={`/admin/calendar/new?customerId=${e.customerId}&locationId=${locationId}`} className={buttonClass("primary", "xs")}>
                      Book
                    </a>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
