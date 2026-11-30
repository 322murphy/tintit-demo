"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { CalendarClock, Loader2, XCircle } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import type { ActionState } from "@/lib/action";
import { cancelBooking, loadRescheduleDates, loadRescheduleSlots, rescheduleBooking } from "@/app/b/[token]/actions";
import { SlotPicker, type PickedSlot } from "./slot-picker";

export function ManageBooking({ token, canChange, windowNote }: { token: string; canChange: boolean; windowNote: string }) {
  const [panel, setPanel] = useState<"none" | "reschedule" | "cancel">("none");
  const [slot, setSlot] = useState<PickedSlot | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [rs, reschedule, rsPending] = useActionState(rescheduleBooking, { ok: false } as ActionState);
  const [cs, cancel, csPending] = useActionState(cancelBooking, { ok: false } as ActionState);
  const seen = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!rs.at || seen.current === rs.at) return;
    seen.current = rs.at;
    if (rs.ok) {
      setPanel("none");
      setSlot(null);
    } else {
      setSlot(null);
      setRefreshKey((k) => k + 1);
    }
  }, [rs]);

  if (!canChange) return <p className="text-sm text-black/60">{windowNote}</p>;

  return (
    <div className="space-y-4">
      {rs.ok && rs.message ? <p role="status" className="rounded-xl bg-green-50 px-4 py-3 text-sm text-green-900">{rs.message}</p> : null}
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={() => setPanel(panel === "reschedule" ? "none" : "reschedule")} aria-expanded={panel === "reschedule"} className={buttonClass("primary", "lg")}>
          <CalendarClock className="size-4" aria-hidden /> Reschedule
        </button>
        <button type="button" onClick={() => setPanel(panel === "cancel" ? "none" : "cancel")} aria-expanded={panel === "cancel"} className={buttonClass("outline", "lg")}>
          <XCircle className="size-4" aria-hidden /> Cancel appointment
        </button>
      </div>
      <p className="text-xs text-black/50">{windowNote}</p>

      {panel === "reschedule" ? (
        <div className="rounded-2xl border border-black/12 bg-[#fafaf8] p-4 sm:p-5">
          <p className="mb-3 font-semibold">Choose a new time</p>
          <SlotPicker tone="light" loadDates={() => loadRescheduleDates(token)} loadSlots={(d) => loadRescheduleSlots(token, d)} value={slot} onChange={setSlot} refreshKey={refreshKey} />
          <form action={reschedule} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <input type="hidden" name="token" value={token} />
            <input type="hidden" name="startsAt" value={slot?.start ?? ""} />
            <p className="text-sm text-black/60">{slot ? `New time: ${slot.dateLabel} at ${slot.label}` : "Pick a date and time above."}</p>
            <button type="submit" disabled={!slot || rsPending} className={buttonClass("primary", "lg")}>
              {rsPending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} Confirm new time
            </button>
          </form>
          {rs.error && !rs.ok ? (
            <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
              {rs.error}
            </p>
          ) : null}
        </div>
      ) : null}

      {panel === "cancel" ? (
        <form action={cancel} className="rounded-2xl border border-red-600/20 bg-red-50/60 p-4 sm:p-5" noValidate>
          <input type="hidden" name="token" value={token} />
          <Textarea label="Why are you cancelling?" name="reason" rows={2} required placeholder="e.g. schedule conflict" className="bg-white" error={cs.fieldErrors?.reason} />
          {cs.error && !cs.ok ? (
            <p role="alert" className="mt-3 rounded-lg bg-red-100 px-3 py-2 text-sm text-red-800">
              {cs.error}
            </p>
          ) : null}
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" onClick={() => setPanel("none")} className={buttonClass("ghost", "md")}>
              Keep my appointment
            </button>
            <button type="submit" disabled={csPending} className={buttonClass("danger", "md")}>
              {csPending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} Cancel appointment
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
