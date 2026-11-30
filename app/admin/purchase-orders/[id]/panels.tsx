"use client";

import { useState } from "react";
import { CheckCircle2, AlertTriangle } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Checkbox, Input, Textarea } from "@/components/ui/field";
import { Dialog, ConfirmSubmit } from "@/components/ui/dialog";
import { formatQty } from "@/components/ops/styles";
import { approvePoAction, cancelPoAction, invoiceRefAction, receivePoAction, returnPoAction, sendPoAction, submitPoAction } from "../actions";

export function PoActions({ poId, status, canUpdate, canApprove, supplierEmail }: { poId: string; status: string; canUpdate: boolean; canApprove: boolean; supplierEmail: string | null }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {status === "draft" && canUpdate ? (
        <ActionForm action={submitPoAction} showStatus={false}>
          <input type="hidden" name="poId" value={poId} />
          <SubmitButton size="sm">Submit for approval</SubmitButton>
        </ActionForm>
      ) : null}
      {status === "pending_approval" && canApprove ? (
        <>
          <ActionForm action={approvePoAction} showStatus={false}>
            <input type="hidden" name="poId" value={poId} />
            <SubmitButton size="sm" variant="success">
              Approve
            </SubmitButton>
          </ActionForm>
          <Dialog trigger="Return to draft" title="Return to draft" description="The requester can revise and resubmit.">
            {(close) => (
              <ActionForm action={returnPoAction} onSuccess={close}>
                {(state) => (
                  <div className="space-y-3">
                    <input type="hidden" name="poId" value={poId} />
                    <Textarea name="reason" label="Reason" required rows={2} error={fieldError(state, "reason")} />
                    <SubmitButton variant="outline">Return to draft</SubmitButton>
                  </div>
                )}
              </ActionForm>
            )}
          </Dialog>
        </>
      ) : null}
      {status === "pending_approval" && !canApprove ? <span className="text-sm text-muted">Waiting for a purchasing approver.</span> : null}
      {status === "approved" && canUpdate ? (
        <Dialog trigger="Mark as sent…" triggerVariant="primary" title="Send to supplier" description="Records that the order was placed. Optionally emails a plain-text summary to the supplier.">
          {() => <SendForm poId={poId} supplierEmail={supplierEmail} />}
        </Dialog>
      ) : null}
      {canUpdate && ["draft", "pending_approval", "approved", "sent"].includes(status) ? (
        <Dialog trigger="Cancel order" triggerVariant="ghost" title="Cancel purchase order">
          {(close) => (
            <ActionForm action={cancelPoAction} onSuccess={close}>
              {(state) => (
                <div className="space-y-3">
                  <input type="hidden" name="poId" value={poId} />
                  <Textarea name="reason" label="Reason" required rows={2} error={fieldError(state, "reason")} />
                  <ConfirmSubmit message="Cancel this purchase order?">Cancel order</ConfirmSubmit>
                </div>
              )}
            </ActionForm>
          )}
        </Dialog>
      ) : null}
    </div>
  );
}

function SendForm({ poId, supplierEmail }: { poId: string; supplierEmail: string | null }) {
  return (
    <ActionForm action={sendPoAction} showStatus={false}>
      {(state) => {
        const email = state.data?.email as string | undefined;
        const warn = state.ok && email && !["sent", "skipped"].includes(email);
        return (
          <div className="space-y-3">
            <input type="hidden" name="poId" value={poId} />
            <Checkbox name="email" label={supplierEmail ? `Email the order to ${supplierEmail}` : "Email the supplier"} hint={supplierEmail ? "Uses your configured email provider. If it isn't configured, nothing is sent and you'll be told." : "No email address on file for this supplier."} disabled={!supplierEmail} defaultChecked={Boolean(supplierEmail)} />
            {state.at && state.ok ? (
              <p role="status" className={warn ? "flex gap-2 rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning" : "flex gap-2 rounded-lg bg-success-bg px-3 py-2 text-sm text-success"}>
                {warn ? <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> : <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />}
                {state.message}
              </p>
            ) : null}
            {state.at && !state.ok ? <p className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">{state.error}</p> : null}
            {!state.ok ? <SubmitButton pendingLabel="Sending…">Mark as sent</SubmitButton> : null}
          </div>
        );
      }}
    </ActionForm>
  );
}

type RecvLine = { id: string; description: string; unit: string; outstanding: number; rollLengthFt: number | null; isFilm: boolean };

export function ReceiveForm({ poId, lines }: { poId: string; lines: RecvLine[] }) {
  const [vals, setVals] = useState<Record<string, string>>({});
  return (
    <ActionForm action={receivePoAction} onSuccess={() => setVals({})}>
      {(state) => (
        <div className="space-y-4">
          <input type="hidden" name="poId" value={poId} />
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[680px] text-sm">
              <thead className="bg-surface-2 text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Line</th>
                  <th className="px-3 py-2 text-right font-medium">Outstanding</th>
                  <th className="w-36 px-3 py-2 text-left font-medium">Receive now</th>
                  <th className="px-3 py-2 text-left font-medium">Lot # / roll codes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {lines.map((l) => {
                  const rolls = l.isFilm && l.rollLengthFt ? l.rollLengthFt : null;
                  const outstandingRolls = rolls ? Math.round(l.outstanding / rolls) : null;
                  return (
                    <tr key={l.id} className="align-top">
                      <td className="px-3 py-2">
                        <p className="font-medium">{l.description}</p>
                        {rolls ? <p className="text-xs text-muted">{rolls} ft per roll — each roll is created with its own code</p> : null}
                      </td>
                      <td className="tabular px-3 py-2 text-right">{rolls ? `${outstandingRolls} roll${outstandingRolls === 1 ? "" : "s"}` : formatQty(l.outstanding, l.unit)}</td>
                      <td className="px-3 py-2">
                        <input type="hidden" name={`mode:${l.id}`} value={rolls ? "rolls" : "qty"} />
                        {rolls ? <input type="hidden" name={`len:${l.id}`} value={rolls} /> : null}
                        <div className="flex items-center gap-1.5">
                          <input
                            name={`qty:${l.id}`}
                            type="number"
                            min="0"
                            step={rolls ? 1 : "any"}
                            max={rolls ? (outstandingRolls ?? undefined) : l.outstanding}
                            inputMode="decimal"
                            value={vals[l.id] ?? ""}
                            onChange={(e) => setVals((v) => ({ ...v, [l.id]: e.target.value }))}
                            aria-label={`Receive ${l.description}`}
                            className="h-9 w-20 rounded-lg border border-border-strong bg-surface px-2 text-right text-sm"
                          />
                          <span className="text-xs text-muted">{rolls ? "rolls" : l.unit}</span>
                          <button type="button" className="text-xs font-medium text-muted underline hover:text-fg" onClick={() => setVals((v) => ({ ...v, [l.id]: String(rolls ? outstandingRolls : l.outstanding) }))}>
                            All
                          </button>
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <div className="grid gap-1.5">
                          <input name={`lot:${l.id}`} placeholder="Lot number" aria-label={`Lot number for ${l.description}`} className="h-9 rounded-lg border border-border-strong bg-surface px-2 text-sm" />
                          {rolls ? <input name={`codes:${l.id}`} placeholder="Roll codes (blank = auto R-###)" aria-label={`Roll codes for ${l.description}`} className="h-9 rounded-lg border border-border-strong bg-surface px-2 font-mono text-xs uppercase" /> : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Input name="notes" label="Receiving notes" placeholder="Packing slip #, damage on arrival…" error={fieldError(state, "notes")} />
          <SubmitButton pendingLabel="Receiving…">Receive stock</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function InvoiceRefForm({ poId, value }: { poId: string; value: string | null }) {
  return (
    <ActionForm action={invoiceRefAction}>
      <input type="hidden" name="poId" value={poId} />
      <div className="flex items-end gap-2">
        <Input wrapperClassName="flex-1" name="supplierInvoiceRef" label="Supplier invoice #" defaultValue={value ?? ""} placeholder="INV-55321" />
        <SubmitButton size="md" variant="outline">
          Save
        </SubmitButton>
      </div>
    </ActionForm>
  );
}
