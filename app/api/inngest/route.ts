import { serve } from "inngest/next";
import { inngest } from "@/lib/inngest/client";
import { processDueAutomationRuns } from "@/lib/events/emit";

const domainEvent = inngest.createFunction(
  { id: "tintit-domain-event" },
  { event: "inngest/function.invoked" },
  async () => ({ ok: true }),
);

const tick = inngest.createFunction(
  { id: "tintit-automation-tick", retries: 3 },
  { cron: "*/5 * * * *" },
  async () => {
    await processDueAutomationRuns(100);
    return { ok: true };
  },
);

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [domainEvent, tick],
});
