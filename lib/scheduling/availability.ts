import { addMinutes, areIntervalsOverlapping, setHours, setMinutes, startOfDay } from "date-fns";

export type Hours = {
  dayOfWeek: number;
  openTime: string | null;
  closeTime: string | null;
  closed: boolean;
};

export type ExistingAppointment = {
  bayId: string | null;
  installerEmployeeId: string | null;
  startsAt: Date;
  endsAt: Date;
  status: string;
};

export type Slot = {
  startsAt: Date;
  endsAt: Date;
  bayId: string;
  installerEmployeeId?: string;
};

const BLOCKED = new Set(["cancelled", "no_show"]);

function parseTime(base: Date, hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return setMinutes(setHours(startOfDay(base), h), m);
}

export function overlaps(
  aStart: Date,
  aEnd: Date,
  bStart: Date,
  bEnd: Date,
) {
  return areIntervalsOverlapping(
    { start: aStart, end: aEnd },
    { start: bStart, end: bEnd },
    { inclusive: false },
  );
}

export function computeAvailability(input: {
  date: Date;
  durationMinutes: number;
  bufferMinutes: number;
  stepMinutes?: number;
  hours: Hours[];
  holidays: { date: string; closed: boolean }[];
  bays: { id: string; active: boolean }[];
  installers?: { id: string }[];
  existing: ExistingAppointment[];
  maxDaily?: number;
}): Slot[] {
  const day = input.date.getDay();
  const ymd = input.date.toISOString().slice(0, 10);
  if (input.holidays.some((h) => h.date === ymd && h.closed)) return [];
  const hours = input.hours.find((h) => h.dayOfWeek === day);
  if (!hours || hours.closed || !hours.openTime || !hours.closeTime) return [];

  const open = parseTime(input.date, hours.openTime.slice(0, 5));
  const close = parseTime(input.date, hours.closeTime.slice(0, 5));
  const step = input.stepMinutes ?? 30;
  const span = input.durationMinutes + input.bufferMinutes;
  const activeBays = input.bays.filter((b) => b.active);
  const slots: Slot[] = [];
  const activeExisting = input.existing.filter((e) => !BLOCKED.has(e.status));

  const sameDayCount = activeExisting.filter(
    (e) => e.startsAt.toISOString().slice(0, 10) === ymd,
  ).length;
  if (input.maxDaily && sameDayCount >= input.maxDaily) return [];

  for (let t = open.getTime(); t + span * 60000 <= close.getTime(); t += step * 60 * 1000) {
    const startsAt = new Date(t);
    const endsAt = addMinutes(startsAt, span);
    for (const bay of activeBays) {
      const bayBusy = activeExisting.some(
        (e) => e.bayId === bay.id && overlaps(startsAt, endsAt, e.startsAt, e.endsAt),
      );
      if (bayBusy) continue;
      if (input.installers && input.installers.length > 0) {
        const installer = input.installers.find(
          (i) =>
            !activeExisting.some(
              (e) =>
                e.installerEmployeeId === i.id &&
                overlaps(startsAt, endsAt, e.startsAt, e.endsAt),
            ),
        );
        if (!installer) continue;
        slots.push({ startsAt, endsAt, bayId: bay.id, installerEmployeeId: installer.id });
        break;
      }
      slots.push({ startsAt, endsAt, bayId: bay.id });
      break;
    }
  }
  return slots;
}

export function hasConflict(input: {
  bayId: string;
  installerEmployeeId?: string | null;
  startsAt: Date;
  endsAt: Date;
  existing: ExistingAppointment[];
  ignoreId?: string;
}) {
  return input.existing.some((e) => {
    if (BLOCKED.has(e.status)) return false;
    if (!overlaps(input.startsAt, input.endsAt, e.startsAt, e.endsAt)) return false;
    if (e.bayId === input.bayId) return true;
    if (
      input.installerEmployeeId &&
      e.installerEmployeeId === input.installerEmployeeId
    ) {
      return true;
    }
    return false;
  });
}
