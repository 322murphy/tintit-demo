import { getDb } from "@/lib/db";
import { processDueJobs, runSweeps } from "@/lib/services/automation";
import { safeEqual } from "@/lib/auth/crypto";

/**
 * Background processor: due automation steps, reminders, hold expiry, overdue
 * invoices, estimate expiry and scheduled campaigns. Call every 1–5 minutes
 * (Vercel Cron sends `Authorization: Bearer $CRON_SECRET`).
 */
async function tick(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return new Response("Unauthorized", { status: 401 });
  const db = await getDb();
  const started = Date.now();
  const sweeps = await runSweeps(db);
  const jobs = await processDueJobs(db, 100);
  let campaigns: unknown = null;
  try {
    const mod = (await import("@/lib/services/marketing")) as { sendDueCampaigns?: (d: typeof db) => Promise<unknown> };
    if (mod.sendDueCampaigns) campaigns = await mod.sendDueCampaigns(db);
  } catch (err) {
    campaigns = { error: err instanceof Error ? err.message : String(err) };
  }
  return Response.json({ ok: true, ms: Date.now() - started, sweeps, jobs, campaigns });
}

export const GET = tick;
export const POST = tick;
