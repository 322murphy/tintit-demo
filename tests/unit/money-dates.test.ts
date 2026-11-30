import { describe, expect, it } from "vitest";
import { allocateProportionally, applyBps, dollarsToCents, formatCents } from "@/lib/money";
import { addDaysToKey, weekdayOfKey, zonedDateKey, zonedToUtc } from "@/lib/dates";

describe("money", () => {
  it("parses dollars into integer cents without float drift", () => {
    expect(dollarsToCents("19.99")).toBe(1999);
    expect(dollarsToCents("$1,234.5")).toBe(123450);
    expect(dollarsToCents("0.1")).toBe(10);
    expect(dollarsToCents("-5")).toBe(-500);
    expect(() => dollarsToCents("12.345")).toThrow();
  });

  it("applies basis points with half-up rounding", () => {
    expect(applyBps(41380, 825)).toBe(3414); // 3413.85
    expect(applyBps(10000, 2500)).toBe(2500);
    expect(applyBps(1, 5000)).toBe(1); // 0.5 rounds up
  });

  it("allocates proportionally so parts always sum to the total", () => {
    const parts = allocateProportionally(1000, [1, 1, 1]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1000);
    expect(parts).toEqual([334, 333, 333]);
    expect(allocateProportionally(0, [5, 5])).toEqual([0, 0]);
  });

  it("formats currency", () => {
    expect(formatCents(123456)).toBe("$1,234.56");
    expect(formatCents(0, { showZero: false })).toBe("—");
  });
});

describe("time zones", () => {
  it("converts Central wall time to UTC across DST", () => {
    expect(zonedToUtc("2026-12-01", "08:00", "America/Chicago").toISOString()).toBe("2026-12-01T14:00:00.000Z");
    expect(zonedToUtc("2026-07-01", "08:00", "America/Chicago").toISOString()).toBe("2026-07-01T13:00:00.000Z");
    // Spring-forward day: 03:30 CDT exists, UTC-5.
    expect(zonedToUtc("2026-03-08", "03:30", "America/Chicago").toISOString()).toBe("2026-03-08T08:30:00.000Z");
  });

  it("derives the local calendar date for an instant", () => {
    expect(zonedDateKey(new Date("2026-12-01T03:00:00Z"), "America/Chicago")).toBe("2026-11-30");
    expect(zonedDateKey(new Date("2026-12-01T03:00:00Z"), "Europe/London")).toBe("2026-12-01");
  });

  it("does date-key arithmetic", () => {
    expect(addDaysToKey("2026-12-31", 1)).toBe("2027-01-01");
    expect(weekdayOfKey("2026-12-01")).toBe(2);
  });
});
