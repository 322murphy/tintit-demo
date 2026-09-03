import { describe, expect, it } from "vitest";
import { evalConditions, interpolate } from "@/lib/automations/types";
import { stageSlugForEvent } from "@/lib/pipeline/stages";

describe("automation conditions", () => {
  it("evaluates numeric and equality conditions", () => {
    expect(
      evalConditions(
        [
          { field: "source", op: "eq", value: "google" },
          { field: "quoteAmount", op: "gte", value: 700 },
        ],
        { source: "google", quoteAmount: 748 },
      ),
    ).toBe(true);
    expect(evalConditions([{ field: "source", op: "eq", value: "google" }], { source: "walk-in" })).toBe(false);
  });

  it("interpolates templates", () => {
    expect(interpolate("Hi {{firstName}}", { firstName: "John" })).toBe("Hi John");
  });
});

describe("pipeline auto-move", () => {
  it("maps lifecycle events to stages", () => {
    expect(stageSlugForEvent("appointment.booked")).toBe("booked");
    expect(stageSlugForEvent("job.ready")).toBe("ready_for_pickup");
    expect(stageSlugForEvent("job.completed")).toBe("completed");
  });
});
