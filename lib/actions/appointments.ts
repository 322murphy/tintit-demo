"use server";

import { addMinutes } from "date-fns";
import { and, eq, gte, lte, notInArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { appointments, bays, businessHours, employees, holidays, jobs, quotes, services } from "@/lib/db/schema";
import { computeAvailability, hasConflict } from "@/lib/scheduling/availability";
import { nextNumber } from "@/lib/numbers";
import { emitDomainEvent } from "@/lib/events/emit";
import { DEFAULT_CHECKLIST } from "@/lib/jobs/checklist";
import { jobChecklistItems } from "@/lib/db/schema";
import { getCompanySettings, calcDeposit } from "@/lib/settings";

export async function getOpenSlots(dateIso: string, durationMinutes = 120, bufferMinutes = 15) {
  const db = await getDb();
  const [y, m, d] = dateIso.split("-").map(Number);
  const date = new Date(y, (m ?? 1) - 1, d ?? 1);
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  const end = new Date(date);
  end.setHours(23, 59, 59, 999);

  const [bayRows, hourRows, holidayRows, existing, installerRows] = await Promise.all([
    db.select().from(bays),
    db.select().from(businessHours),
    db.select().from(holidays),
    db
      .select()
      .from(appointments)
      .where(
        and(
          gte(appointments.startsAt, start),
          lte(appointments.startsAt, end),
          notInArray(appointments.status, ["cancelled", "no_show"]),
        ),
      ),
    db.select().from(employees).where(eq(employees.canInstall, true)),
  ]);

  return computeAvailability({
    date,
    durationMinutes,
    bufferMinutes,
    hours: hourRows.map((h) => ({
      dayOfWeek: h.dayOfWeek,
      openTime: h.openTime,
      closeTime: h.closeTime,
      closed: h.closed,
    })),
    holidays: holidayRows.map((h) => ({ date: String(h.date), closed: h.closed })),
    bays: bayRows,
    installers: installerRows.map((i) => ({ id: i.id })),
    existing: existing.map((e) => ({
      bayId: e.bayId,
      installerEmployeeId: e.installerEmployeeId,
      startsAt: e.startsAt,
      endsAt: e.endsAt,
      status: e.status,
    })),
  });
}

export async function bookAppointment(input: {
  quoteId?: string;
  customerId?: string;
  vehicleId?: string;
  leadId?: string;
  startsAt: string;
  bayId: string;
  installerEmployeeId?: string;
  notes?: string;
}) {
  const db = await getDb();
  const company = await getCompanySettings();
  let duration = 120;
  let buffer = 15;
  let quote;
  if (input.quoteId) {
    const [q] = await db.select().from(quotes).where(eq(quotes.id, input.quoteId)).limit(1);
    quote = q;
    if (q?.serviceId) {
      const [svc] = await db.select().from(services).where(eq(services.id, q.serviceId)).limit(1);
      if (svc) {
        duration = svc.durationMinutes;
        buffer = svc.bufferMinutes;
      }
    }
  }

  const startsAt = new Date(input.startsAt);
  const endsAt = addMinutes(startsAt, duration + buffer);

  const existing = await db.select().from(appointments);
  if (
    hasConflict({
      bayId: input.bayId,
      installerEmployeeId: input.installerEmployeeId,
      startsAt,
      endsAt,
      existing: existing.map((e) => ({
        bayId: e.bayId,
        installerEmployeeId: e.installerEmployeeId,
        startsAt: e.startsAt,
        endsAt: e.endsAt,
        status: e.status,
      })),
    })
  ) {
    throw new Error("That time is no longer available.");
  }

  const number = await nextNumber("appointments", "A");
  const [appt] = await db
    .insert(appointments)
    .values({
      number,
      customerId: input.customerId ?? quote?.customerId,
      vehicleId: input.vehicleId ?? quote?.vehicleId,
      quoteId: input.quoteId,
      leadId: input.leadId ?? quote?.leadId,
      serviceId: quote?.serviceId,
      packageId: quote?.packageId,
      bayId: input.bayId,
      installerEmployeeId: input.installerEmployeeId,
      status: "scheduled",
      startsAt,
      endsAt,
      durationMinutes: duration,
      bufferMinutes: buffer,
      notes: input.notes,
    })
    .returning();

  const price = quote?.totalCents ?? 0;
  const deposit = quote?.depositCents ?? calcDeposit(price, company);

  const jobNumber = await nextNumber("jobs", "J");
  const [job] = await db
    .insert(jobs)
    .values({
      number: jobNumber,
      customerId: appt.customerId,
      vehicleId: appt.vehicleId,
      appointmentId: appt.id,
      quoteId: appt.quoteId,
      leadId: appt.leadId,
      serviceId: appt.serviceId,
      packageId: appt.packageId,
      bayId: appt.bayId,
      installerEmployeeId: appt.installerEmployeeId,
      status: "pending",
      coverage: quote?.coverage,
      scheduledStart: startsAt,
      expectedCompletion: endsAt,
      priceCents: price,
      depositCents: deposit,
      balanceCents: Math.max(price - deposit, 0),
    })
    .returning();

  await db.insert(jobChecklistItems).values(
    DEFAULT_CHECKLIST.map((item, i) => ({
      jobId: job.id,
      key: item.key,
      label: item.label,
      sortOrder: i,
    })),
  );

  await emitDomainEvent("appointment.booked", {
    appointmentId: appt.id,
    jobId: job.id,
    leadId: appt.leadId,
    customerId: appt.customerId,
    quoteId: appt.quoteId,
    startsAt: startsAt.toISOString(),
    depositCents: deposit,
  });

  return { appointment: appt, job, depositCents: deposit, totalCents: price };
}

export async function cancelAppointment(appointmentId: string, reason?: string) {
  const db = await getDb();
  const [appt] = await db.select().from(appointments).where(eq(appointments.id, appointmentId)).limit(1);
  if (!appt) throw new Error("Appointment not found");
  await db
    .update(appointments)
    .set({ status: "cancelled", cancelledAt: new Date(), cancelReason: reason, updatedAt: new Date() })
    .where(eq(appointments.id, appointmentId));
  await emitDomainEvent("appointment.cancelled", {
    appointmentId,
    leadId: appt.leadId,
    customerId: appt.customerId,
  });
}

export async function markNoShow(appointmentId: string) {
  const db = await getDb();
  const [appt] = await db.select().from(appointments).where(eq(appointments.id, appointmentId)).limit(1);
  if (!appt) throw new Error("Appointment not found");
  await db
    .update(appointments)
    .set({ status: "no_show", noShowAt: new Date(), updatedAt: new Date() })
    .where(eq(appointments.id, appointmentId));
  if (appt.customerId) {
    const { customers } = await import("@/lib/db/schema");
    const [c] = await db.select().from(customers).where(eq(customers.id, appt.customerId)).limit(1);
    if (c) {
      await db
        .update(customers)
        .set({ noShowCount: (c.noShowCount ?? 0) + 1, updatedAt: new Date() })
        .where(eq(customers.id, c.id));
    }
  }
  await emitDomainEvent("appointment.missed", {
    appointmentId,
    leadId: appt.leadId,
    customerId: appt.customerId,
  });
}

export async function rescheduleAppointment(appointmentId: string, startsAtIso: string, bayId: string) {
  const db = await getDb();
  const [appt] = await db.select().from(appointments).where(eq(appointments.id, appointmentId)).limit(1);
  if (!appt) throw new Error("Appointment not found");
  const startsAt = new Date(startsAtIso);
  const endsAt = addMinutes(startsAt, appt.durationMinutes + appt.bufferMinutes);
  const existing = (await db.select().from(appointments)).filter((e) => e.id !== appointmentId);
  if (
    hasConflict({
      bayId,
      installerEmployeeId: appt.installerEmployeeId,
      startsAt,
      endsAt,
      existing: existing.map((e) => ({
        bayId: e.bayId,
        installerEmployeeId: e.installerEmployeeId,
        startsAt: e.startsAt,
        endsAt: e.endsAt,
        status: e.status,
      })),
    })
  ) {
    throw new Error("That time is no longer available.");
  }
  await db
    .update(appointments)
    .set({ startsAt, endsAt, bayId, status: "scheduled", updatedAt: new Date() })
    .where(eq(appointments.id, appointmentId));
  await emitDomainEvent("appointment.booked", {
    appointmentId,
    leadId: appt.leadId,
    customerId: appt.customerId,
    rescheduled: true,
  });
}
