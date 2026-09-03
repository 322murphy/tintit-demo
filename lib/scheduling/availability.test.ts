import { describe, expect, it } from "vitest";
import { computeAvailability, hasConflict } from "@/lib/scheduling/availability";

const hours = [{ dayOfWeek: 2, openTime: "09:00", closeTime: "12:00", closed: false }];
const bays = [{ id: "bay-1", active: true }];

describe("availability", () => {
  it("does not double-book a bay", () => {
    const date = new Date(2026, 7, 25);
    expect(date.getDay()).toBe(2);
    const existing = [
      {
        bayId: "bay-1",
        installerEmployeeId: "inst-1",
        startsAt: new Date(2026, 7, 25, 9, 0, 0),
        endsAt: new Date(2026, 7, 25, 11, 0, 0),
        status: "scheduled",
      },
    ];
    const slots = computeAvailability({
      date,
      durationMinutes: 60,
      bufferMinutes: 0,
      stepMinutes: 60,
      hours,
      holidays: [],
      bays,
      existing,
    });
    expect(slots.every((s) => s.startsAt.getHours() >= 11)).toBe(true);
    expect(
      hasConflict({
        bayId: "bay-1",
        startsAt: new Date(2026, 7, 25, 9, 30, 0),
        endsAt: new Date(2026, 7, 25, 10, 30, 0),
        existing,
      }),
    ).toBe(true);
  });
});
