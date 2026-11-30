import { describe, expect, it } from "vitest";
import { computeSlots } from "@/lib/scheduling/availability";
import { evaluateConditions } from "@/lib/services/automation";
import { zonedToUtc } from "@/lib/dates";

const TZ = "America/Chicago";
const hours = { "2": { open: "08:00", close: "12:00" } };
const base = {
  dateKey: "2026-12-01",
  timeZone: TZ,
  hours,
  closedDates: [],
  durationMin: 120,
  bufferMin: 0,
  slotIntervalMin: 60,
  leadTimeHours: 0,
  now: new Date("2026-11-30T00:00:00Z"),
};
const busy = { start: zonedToUtc("2026-12-01", "09:00", TZ), end: zonedToUtc("2026-12-01", "11:00", TZ) };

describe("availability", () => {
  it("never offers a slot that overlaps a busy bay", () => {
    const slots = computeSlots({ ...base, bays: [{ id: "b1", capabilities: [], busy: [busy] }], technicians: [{ id: "t1", skills: [], hours, busy: [] }] });
    expect(slots).toHaveLength(0);
  });

  it("uses a free bay when another is busy", () => {
    const slots = computeSlots({
      ...base,
      bays: [
        { id: "b1", capabilities: [], busy: [busy] },
        { id: "b2", capabilities: [], busy: [] },
      ],
      technicians: [{ id: "t1", skills: [], hours, busy: [] }],
    });
    expect(slots.map((s) => s.start.toISOString())).toEqual(["2026-12-01T14:00:00.000Z", "2026-12-01T15:00:00.000Z", "2026-12-01T16:00:00.000Z"]);
    expect(slots.every((s) => s.bayId === "b2")).toBe(true);
  });

  it("respects technician time off, skills, closures and lead time", () => {
    const bays = [{ id: "b1", capabilities: [], busy: [] }];
    expect(computeSlots({ ...base, bays, technicians: [{ id: "t1", skills: [], hours, busy: [busy] }] })).toHaveLength(0);
    expect(computeSlots({ ...base, bays, requiredSkill: "windshield", technicians: [{ id: "t1", skills: ["automotive"], hours, busy: [] }] })).toHaveLength(0);
    expect(computeSlots({ ...base, bays, closedDates: ["2026-12-01"], technicians: [{ id: "t1", skills: [], hours, busy: [] }] })).toHaveLength(0);
    const late = computeSlots({ ...base, bays, now: zonedToUtc("2026-12-01", "08:30", TZ), technicians: [{ id: "t1", skills: [], hours, busy: [] }] });
    expect(late.map((s) => s.start.toISOString())).toEqual(["2026-12-01T15:00:00.000Z", "2026-12-01T16:00:00.000Z"]);
  });

  it("returns nothing on closed weekdays", () => {
    expect(computeSlots({ ...base, dateKey: "2026-12-06", bays: [{ id: "b1", capabilities: [], busy: [] }], technicians: [{ id: "t1", skills: [], hours, busy: [] }] })).toHaveLength(0);
  });
});

describe("automation conditions", () => {
  const payload = { source: "instant_quote", totalCents: 50000, nested: { kind: "automotive" }, empty: "" };
  it("evaluates comparison operators", () => {
    expect(evaluateConditions([{ field: "source", op: "eq", value: "instant_quote" }], payload)).toBe(true);
    expect(evaluateConditions([{ field: "totalCents", op: "gt", value: 40000 }], payload)).toBe(true);
    expect(evaluateConditions([{ field: "totalCents", op: "lt", value: 40000 }], payload)).toBe(false);
    expect(evaluateConditions([{ field: "nested.kind", op: "in", value: ["automotive", "residential"] }], payload)).toBe(true);
    expect(evaluateConditions([{ field: "empty", op: "exists" }], payload)).toBe(false);
    expect(evaluateConditions([], payload)).toBe(true);
  });
});
