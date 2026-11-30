import { sql } from "drizzle-orm";
import { dbDriver, getDb } from "@/lib/db";
import { emailConfigured } from "@/lib/integrations/email";
import { smsConfigured } from "@/lib/integrations/sms";
import { paymentProvider } from "@/lib/integrations/payments";
import { aiProvider } from "@/lib/integrations/ai";

/** Liveness + readiness. Reports configuration booleans only — never secrets. */
export async function GET() {
  const started = Date.now();
  try {
    const db = await getDb();
    await db.execute(sql`select 1`);
    return Response.json(
      {
        status: "ok",
        db: { driver: dbDriver(), latencyMs: Date.now() - started },
        integrations: { payments: paymentProvider(), email: emailConfigured(), sms: smsConfigured(), ai: aiProvider() ?? false },
        demoMode: process.env.DEMO_MODE === "true",
        time: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return Response.json({ status: "error", error: err instanceof Error ? err.message : "unknown" }, { status: 503 });
  }
}
