"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { bookAppointment } from "@/lib/actions/appointments";
import { createPaymentLink } from "@/lib/actions/payments";
import { formatMoney } from "@/lib/utils";

type Slot = { startsAt: string; endsAt: string; bayId: string; installerEmployeeId?: string };

export function BookingWizard({
  quoteId,
  quoteTotal,
  deposit,
}: {
  quoteId?: string;
  quoteTotal: number;
  deposit: number;
}) {
  const router = useRouter();
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [slots, setSlots] = useState<Slot[]>([]);
  const [selected, setSelected] = useState<Slot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    fetch(`/api/availability?date=${date}`)
      .then((r) => r.json())
      .then((d) => setSlots(d.slots ?? []))
      .catch(() => setSlots([]));
  }, [date]);

  async function book() {
    if (!selected) return;
    setPending(true);
    setError(null);
    try {
      const result = await bookAppointment({
        quoteId,
        startsAt: selected.startsAt,
        bayId: selected.bayId,
        installerEmployeeId: selected.installerEmployeeId,
      });
      if (result.depositCents > 0) {
        const pay = await createPaymentLink({ jobId: result.job.id, kind: "deposit" });
        if (pay.ok && pay.url) {
          window.location.href = pay.url;
          return;
        }
        setError(pay.ok ? null : `Appointment booked. Deposit link unavailable: ${pay.error}`);
      }
      router.push(`/portal/login?booked=${result.appointment.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not book");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <label className="text-sm text-white/70">Date</label>
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="mt-1 h-10 rounded-md border border-white/15 bg-black/40 px-3"
        />
      </div>
      <div className="grid gap-2 md:grid-cols-3">
        {slots.map((slot) => (
          <button
            key={slot.startsAt}
            type="button"
            onClick={() => setSelected(slot)}
            className={`rounded-md border px-3 py-2 text-sm ${selected?.startsAt === slot.startsAt ? "border-[#F5C400] bg-[#F5C400]/10" : "border-white/10"}`}
          >
            {new Date(slot.startsAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
          </button>
        ))}
        {!slots.length ? <p className="text-white/50">No openings this day.</p> : null}
      </div>
      <p>
        Total {formatMoney(quoteTotal)} · Deposit due {formatMoney(deposit)}
      </p>
      {error ? <p className="text-sm text-red-400">{error}</p> : null}
      <Button disabled={!selected || pending} onClick={book}>
        {pending ? "Booking…" : "Confirm appointment"}
      </Button>
    </div>
  );
}
