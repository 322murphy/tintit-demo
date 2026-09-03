import { getDb } from "@/lib/db";
import { appointments } from "@/lib/db/schema";
import { addDays, startOfWeek } from "date-fns";
import { rescheduleAppointment } from "@/lib/actions/appointments";

export default async function SchedulePage() {
  const rows = await (await getDb()).select().from(appointments);
  const start = startOfWeek(new Date(), { weekStartsOn: 1 });
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  return (
    <div>
      <h1 className="text-2xl font-black">Schedule</h1>
      <p className="text-sm text-white/50">Week view · capacity comes from bays, hours, and existing appointments.</p>
      <div className="mt-4 grid gap-3 md:grid-cols-7">
        {days.map((day) => {
          const ymd = day.toISOString().slice(0, 10);
          const items = rows.filter((a) => a.startsAt.toISOString().slice(0, 10) === ymd && a.status !== "cancelled");
          return (
            <div key={ymd} className="rounded-xl border border-white/10 p-2">
              <p className="text-xs font-bold">{day.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}</p>
              <ul className="mt-2 space-y-2 text-xs">
                {items.map((a) => (
                  <li key={a.id} className="rounded bg-white/5 p-2">
                    <p className="font-semibold">{a.startsAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</p>
                    <p>{a.number}</p>
                    <p>{a.status}</p>
                    <form
                      action={async (fd) => {
                        "use server";
                        const next = String(fd.get("startsAt"));
                        if (a.bayId) await rescheduleAppointment(a.id, next, a.bayId);
                      }}
                    >
                      <input type="datetime-local" name="startsAt" className="mt-1 w-full bg-black text-[10px]" />
                      <button className="text-[#F5C400]">Reschedule</button>
                    </form>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}
