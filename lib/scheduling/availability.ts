import { addDaysToKey, addMinutes, overlaps, weekdayOfKey, zonedToUtc, type ZonedParts } from "@/lib/dates";
import type { WeeklyHours } from "@/lib/db/schema";

/** Pure slot calculator. The booking service re-validates inside a transaction and the DB enforces exclusion constraints. */

export type Busy = { start: Date; end: Date };

export type AvailabilityInput = {
  dateKey: string;
  timeZone: string;
  hours: WeeklyHours;
  closedDates: string[];
  durationMin: number;
  bufferMin: number;
  slotIntervalMin: number;
  leadTimeHours: number;
  now: Date;
  bays: { id: string; capabilities: string[]; busy: Busy[] }[];
  technicians: { id: string; skills: string[]; hours: WeeklyHours; busy: Busy[] }[];
  requiredSkill?: string | null;
  requiredBayCapability?: string | null;
  /** Mobile/site visits only need a technician. */
  needsBay?: boolean;
};

export type Slot = { start: Date; end: Date; bayId: string | null; technicianId: string | null };

function window(hours: WeeklyHours, dateKey: string, tz: string) {
  const h = hours[String(weekdayOfKey(dateKey))];
  if (!h) return null;
  return { open: zonedToUtc(dateKey, h.open, tz), close: zonedToUtc(dateKey, h.close, tz) };
}

export function computeSlots(input: AvailabilityInput): Slot[] {
  if (input.closedDates.includes(input.dateKey)) return [];
  const shop = window(input.hours, input.dateKey, input.timeZone);
  if (!shop) return [];
  const earliest = addMinutes(input.now, input.leadTimeHours * 60);
  const needsBay = input.needsBay ?? true;

  const bays = input.bays.filter((b) => !input.requiredBayCapability || b.capabilities.includes(input.requiredBayCapability));
  const techs = input.technicians
    .filter((t) => !input.requiredSkill || t.skills.includes(input.requiredSkill))
    .map((t) => ({ ...t, win: window(t.hours, input.dateKey, input.timeZone) }))
    .filter((t) => t.win);

  if (needsBay && bays.length === 0) return [];
  if (techs.length === 0) return [];

  const slots: Slot[] = [];
  for (let start = shop.open; addMinutes(start, input.durationMin) <= shop.close; start = addMinutes(start, input.slotIntervalMin)) {
    if (start < earliest) continue;
    const end = addMinutes(start, input.durationMin);
    const blockEnd = addMinutes(end, input.bufferMin);

    const tech = techs.find((t) => t.win!.open <= start && end <= t.win!.close && !t.busy.some((b) => overlaps(start, blockEnd, b.start, addMinutes(b.end, 0))));
    if (!tech) continue;
    let bayId: string | null = null;
    if (needsBay) {
      const bay = bays.find((b) => !b.busy.some((x) => overlaps(start, blockEnd, x.start, x.end)));
      if (!bay) continue;
      bayId = bay.id;
    }
    slots.push({ start, end, bayId, technicianId: tech.id });
  }
  return slots;
}

/** Days (date keys) from today forward, used by the booking calendar strip. */
export function upcomingDateKeys(todayKey: string, days: number) {
  return Array.from({ length: days }, (_, i) => addDaysToKey(todayKey, i));
}

export function isOpenOn(hours: WeeklyHours, dateKey: string) {
  return Boolean(hours[String(weekdayOfKey(dateKey))]);
}

export type { ZonedParts };
