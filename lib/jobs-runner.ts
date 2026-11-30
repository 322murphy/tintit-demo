import "server-only";
import { after } from "next/server";
import { getDb } from "@/lib/db";
import { processDueJobs } from "@/lib/services/automation";

/** Runs due background jobs after the response is sent (immediate steps feel instant; delayed ones wait for the cron tick). */
export function kickJobs() {
  try {
    after(async () => {
      try {
        await processDueJobs(await getDb(), 25);
      } catch (err) {
        console.error("[jobs] processing failed", err);
      }
    });
  } catch {
    // Outside a request scope (scripts/tests) — the cron tick will pick jobs up.
  }
}
