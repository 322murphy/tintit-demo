import { NextResponse } from "next/server";
import { processDueAutomationRuns } from "@/lib/events/emit";
import { getDb, isDbConfigured } from "@/lib/db";
import { appointments } from "@/lib/db/schema";
import { and, eq } from "drizzle-orm";
import { emitDomainEvent } from "@/lib/events/emit";
import { sendSms } from "@/lib/integrations/messaging";
import { customers } from "@/lib/db/schema";
import { dailySummary } from "@/lib/reports";
import { notifications, profiles } from "@/lib/db/schema";

export async function GET() {
  if (!isDbConfigured()) return NextResponse.json({ error: "DATABASE_URL missing" }, { status: 503 });
  await processDueAutomationRuns(100);

  const db = await getDb();
  const now = new Date();
  const in24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const in25h = new Date(now.getTime() + 25 * 60 * 60 * 1000);
  const upcoming = await db.select().from(appointments);
  for (const appt of upcoming) {
    if (!["scheduled", "confirmed"].includes(appt.status)) continue;
    if (!appt.reminder24hSentAt && appt.startsAt >= in24h && appt.startsAt <= in25h) {
      if (appt.customerId) {
        const [customer] = await db.select().from(customers).where(eq(customers.id, appt.customerId)).limit(1);
        if (customer?.phone) {
          await sendSms(
            customer.phone,
            `Reminder: Your tint appointment is tomorrow at ${appt.startsAt.toLocaleString()}.`,
          );
        }
      }
      await db.update(appointments).set({ reminder24hSentAt: now }).where(eq(appointments.id, appt.id));
      await emitDomainEvent("appointment.approaching", {
        appointmentId: appt.id,
        customerId: appt.customerId,
        leadId: appt.leadId,
      });
    }
    if (appt.startsAt < new Date(now.getTime() - 30 * 60 * 1000) && appt.status === "scheduled") {
      await db
        .update(appointments)
        .set({ status: "no_show", noShowAt: now, updatedAt: now })
        .where(and(eq(appointments.id, appt.id), eq(appointments.status, "scheduled")));
      await emitDomainEvent("appointment.missed", {
        appointmentId: appt.id,
        customerId: appt.customerId,
        leadId: appt.leadId,
      });
    }
  }

  if (now.getHours() === 18 && now.getMinutes() < 10) {
    const summary = await dailySummary();
    const owners = await db.select().from(profiles).where(eq(profiles.role, "owner"));
    for (const owner of owners) {
      await db.insert(notifications).values({
        profileId: owner.id,
        title: "Daily owner summary",
        body: `Revenue $${(summary.metrics.todayRevenue / 100).toFixed(0)} · ${summary.exceptions.length} items need attention`,
        href: "/app",
        kind: "summary",
      });
    }
  }

  return NextResponse.json({ ok: true });
}
