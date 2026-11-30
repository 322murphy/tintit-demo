/**
 * Local background worker. In production use a real scheduler hitting
 * /api/cron/tick (see vercel.json); this interval only runs for long-lived
 * Node servers where ENABLE_INPROCESS_WORKER isn't "false".
 */
export async function register() {
  // Positive NEXT_RUNTIME branch so the edge bundle drops the Node-only imports below.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.ENABLE_INPROCESS_WORKER === "false") return;
    if (process.env.NODE_ENV === "production" && process.env.ENABLE_INPROCESS_WORKER !== "true") return;
    const g = globalThis as unknown as { __tintitWorker?: ReturnType<typeof setInterval> };
    if (g.__tintitWorker) return;
    g.__tintitWorker = setInterval(async () => {
      try {
        const { getDb } = await import("./lib/db");
        const { processDueJobs, runSweeps } = await import("./lib/services/automation");
        const db = await getDb();
        await runSweeps(db);
        await processDueJobs(db, 50);
      } catch (err) {
        console.error("[worker]", err instanceof Error ? err.message : err);
      }
    }, 60_000);
  }
}
