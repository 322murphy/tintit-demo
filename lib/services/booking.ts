import { and, eq, gte, inArray, lt, or, isNull, sql } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import {
  appointments,
  closures,
  employeeProfiles,
  installationBays,
  invoices,
  jobAssignments,
  jobs,
  leads,
  locationMemberships,
  locations,
  timeOffRequests,
  users,
  type AppointmentStatus,
} from "@/lib/db/schema";
import { computeSlots, type Busy } from "@/lib/scheduling/availability";
import { addDaysToKey, addMinutes, startOfZonedDay, zonedDateKey } from "@/lib/dates";
import { badRequest, conflict, notFound, pgErrorCode } from "@/lib/errors";
import { emitEvent } from "./automation";
import { logActivity } from "./core";

export const ACTIVE_APPOINTMENT: AppointmentStatus[] = ["hold", "pending_deposit", "confirmed", "checked_in", "in_progress"];

async function locationOrThrow(db: DbOrTx, orgId: string, locationId: string) {
  const [loc] = await db.select().from(locations).where(and(eq(locations.id, locationId), eq(locations.orgId, orgId))).limit(1);
  if (!loc) throw notFound("Location");
  return loc;
}

/** Installers who can work at the location (membership or all-location role). */
async function techniciansFor(db: DbOrTx, orgId: string, locationId: string) {
  const rows = await db
    .select({ user: users, profile: employeeProfiles })
    .from(users)
    .innerJoin(employeeProfiles, eq(employeeProfiles.userId, users.id))
    .where(and(eq(users.orgId, orgId), eq(users.isActive, true), eq(employeeProfiles.isInstaller, true)));
  const members = await db.select().from(locationMemberships).where(eq(locationMemberships.locationId, locationId));
  const memberIds = new Set(members.map((m) => m.userId));
  return rows.filter((r) => memberIds.has(r.user.id));
}

export type AvailabilityQuery = { locationId: string; dateKey: string; durationMin: number; needsBay?: boolean; requiredSkill?: string | null; excludeAppointmentId?: string | null };

export async function getAvailability(db: DbOrTx, orgId: string, q: AvailabilityQuery) {
  const loc = await locationOrThrow(db, orgId, q.locationId);
  const rules = loc.bookingRules;
  const dayStart = startOfZonedDay(q.dateKey, loc.timezone);
  const dayEnd = startOfZonedDay(addDaysToKey(q.dateKey, 1), loc.timezone);
  const now = new Date();

  const bays = await db.select().from(installationBays).where(and(eq(installationBays.locationId, loc.id), eq(installationBays.isActive, true)));
  const techs = await techniciansFor(db, orgId, loc.id);
  const appts = await db
    .select()
    .from(appointments)
    .where(
      and(
        eq(appointments.orgId, orgId),
        inArray(appointments.status, ACTIVE_APPOINTMENT),
        lt(appointments.startsAt, dayEnd),
        gte(appointments.endsAt, addMinutes(dayStart, -rules.bufferMin)),
        or(isNull(appointments.holdExpiresAt), gte(appointments.holdExpiresAt, now), sql`${appointments.status} not in ('hold', 'pending_deposit')`),
      ),
    );
  const relevant = appts.filter((a) => a.id !== q.excludeAppointmentId);
  const timeOff = techs.length
    ? await db
        .select()
        .from(timeOffRequests)
        .where(and(inArray(timeOffRequests.userId, techs.map((t) => t.user.id)), eq(timeOffRequests.status, "approved"), lt(timeOffRequests.startsAt, dayEnd), gte(timeOffRequests.endsAt, dayStart)))
    : [];
  const closed = await db.select().from(closures).where(and(eq(closures.orgId, orgId), or(isNull(closures.locationId), eq(closures.locationId, loc.id)), eq(closures.date, q.dateKey)));

  const withBuffer = (a: { startsAt: Date; endsAt: Date }): Busy => ({ start: a.startsAt, end: addMinutes(a.endsAt, rules.bufferMin) });
  const slots = computeSlots({
    dateKey: q.dateKey,
    timeZone: loc.timezone,
    hours: loc.hours,
    closedDates: closed.map((c) => c.date),
    durationMin: q.durationMin,
    bufferMin: rules.bufferMin,
    slotIntervalMin: rules.slotIntervalMin,
    leadTimeHours: rules.leadTimeHours,
    now,
    bays: bays.map((b) => ({ id: b.id, capabilities: b.capabilities, busy: relevant.filter((a) => a.bayId === b.id).map(withBuffer) })),
    technicians: techs.map((t) => ({
      id: t.user.id,
      skills: t.profile.skills,
      hours: Object.keys(t.profile.workingHours).length ? t.profile.workingHours : loc.hours,
      busy: [...relevant.filter((a) => a.technicianId === t.user.id).map(withBuffer), ...timeOff.filter((o) => o.userId === t.user.id).map((o) => ({ start: o.startsAt, end: o.endsAt }))],
    })),
    requiredSkill: q.requiredSkill,
    needsBay: q.needsBay ?? true,
  });
  return { location: loc, slots };
}

/** Next N open dates with at least one slot — for the booking calendar. */
export async function availableDates(db: DbOrTx, orgId: string, locationId: string, durationMin: number, days = 21) {
  const loc = await locationOrThrow(db, orgId, locationId);
  const today = zonedDateKey(new Date(), loc.timezone);
  const out: { dateKey: string; count: number }[] = [];
  const max = Math.min(days, loc.bookingRules.maxDaysAhead);
  for (let i = 0; i < max; i++) {
    const key = addDaysToKey(today, i);
    const { slots } = await getAvailability(db, orgId, { locationId, dateKey: key, durationMin });
    out.push({ dateKey: key, count: slots.length });
  }
  return out;
}

export type HoldInput = {
  locationId: string;
  startsAt: Date;
  durationMin: number;
  customerId: string;
  vehicleId?: string | null;
  propertyId?: string | null;
  estimateId?: string | null;
  jobId?: string | null;
  leadId?: string | null;
  title: string;
  kind?: (typeof appointments.$inferInsert)["kind"];
  createdVia: "web" | "staff" | "portal" | "partner";
  depositCents: number;
  notes?: string | null;
  /** Staff may pick resources explicitly; otherwise the first free pair is used. */
  bayId?: string | null;
  technicianId?: string | null;
  needsBay?: boolean;
};

/**
 * Reserves a slot. Re-validates availability in the same transaction and relies
 * on the DB exclusion constraints as the final guard against double booking.
 */
export async function createAppointment(db: DbOrTx, orgId: string, input: HoldInput, actorId?: string | null) {
  const loc = await locationOrThrow(db, orgId, input.locationId);
  await db.update(appointments).set({ status: "expired" }).where(and(eq(appointments.orgId, orgId), inArray(appointments.status, ["hold", "pending_deposit"]), lt(appointments.holdExpiresAt, new Date())));

  let bayId = input.bayId ?? null;
  let technicianId = input.technicianId ?? null;
  if (!bayId || !technicianId) {
    const { slots } = await getAvailability(db, orgId, { locationId: loc.id, dateKey: zonedDateKey(input.startsAt, loc.timezone), durationMin: input.durationMin, needsBay: input.needsBay });
    const slot = slots.find((s) => s.start.getTime() === input.startsAt.getTime());
    if (!slot && input.createdVia !== "staff") throw conflict("Sorry — that time was just taken. Please choose another slot.");
    bayId ??= slot?.bayId ?? null;
    technicianId ??= slot?.technicianId ?? null;
  }

  const needsDeposit = input.depositCents > 0 && input.createdVia !== "staff";
  const status: AppointmentStatus = needsDeposit ? "pending_deposit" : "confirmed";
  const holdMinutes = loc.bookingRules.holdMinutes;
  try {
    const [appt] = await db
      .insert(appointments)
      .values({
        orgId,
        locationId: loc.id,
        kind: input.kind ?? "install",
        status,
        customerId: input.customerId,
        vehicleId: input.vehicleId ?? null,
        propertyId: input.propertyId ?? null,
        estimateId: input.estimateId ?? null,
        jobId: input.jobId ?? null,
        leadId: input.leadId ?? null,
        bayId,
        technicianId,
        startsAt: input.startsAt,
        endsAt: addMinutes(input.startsAt, input.durationMin),
        holdExpiresAt: needsDeposit ? addMinutes(new Date(), Math.max(holdMinutes, 30)) : null,
        title: input.title,
        notes: input.notes ?? null,
        depositCents: input.depositCents,
        createdVia: input.createdVia,
      })
      .returning();
    if (input.jobId) {
      await db
        .update(jobs)
        .set({ appointmentId: appt.id, scheduledStart: appt.startsAt, scheduledEnd: appt.endsAt, bayId, status: needsDeposit ? "awaiting_deposit" : "scheduled", updatedAt: new Date() })
        .where(and(eq(jobs.id, input.jobId), inArray(jobs.status, ["pending", "awaiting_deposit", "scheduled"])));
      if (technicianId) await db.insert(jobAssignments).values({ jobId: input.jobId, userId: technicianId, role: "lead" }).onConflictDoNothing();
    }
    if (input.leadId && !needsDeposit) await db.update(leads).set({ stageKey: "scheduled", stageChangedAt: new Date() }).where(eq(leads.id, input.leadId));
    await logActivity(db, { orgId, type: "appointment.booked", summary: `${input.title} booked for ${appt.startsAt.toISOString()} (${input.createdVia})`, customerId: input.customerId, jobId: input.jobId, estimateId: input.estimateId, userId: actorId });
    await emitEvent(db, {
      orgId,
      type: "appointment.booked",
      entityType: "appointment",
      entityId: appt.id,
      payload: { appointmentId: appt.id, customerId: input.customerId, vehicleId: input.vehicleId, estimateId: input.estimateId, jobId: input.jobId, leadId: input.leadId, locationId: loc.id, status },
      actorId,
    });
    if (status === "confirmed") {
      await emitEvent(db, { orgId, type: "appointment.confirmed", entityType: "appointment", entityId: appt.id, payload: { appointmentId: appt.id, customerId: input.customerId, vehicleId: input.vehicleId, jobId: input.jobId, locationId: loc.id } });
    }
    return appt;
  } catch (err) {
    if (pgErrorCode(err) === "23P01") throw conflict("That time overlaps another booking. Please choose another slot.");
    throw err;
  }
}

/** Called after a verified deposit payment. Idempotent. */
export async function confirmAfterDeposit(db: DbOrTx, orgId: string, invoiceId: string) {
  const [inv] = await db.select().from(invoices).where(and(eq(invoices.id, invoiceId), eq(invoices.orgId, orgId))).limit(1);
  if (!inv?.jobId) return null;
  const [appt] = await db.select().from(appointments).where(and(eq(appointments.jobId, inv.jobId), inArray(appointments.status, ["pending_deposit", "hold", "expired"]))).limit(1);
  await db.update(jobs).set({ status: appt ? "scheduled" : "pending", updatedAt: new Date() }).where(and(eq(jobs.id, inv.jobId), eq(jobs.status, "awaiting_deposit")));
  const [job] = await db.select().from(jobs).where(eq(jobs.id, inv.jobId)).limit(1);
  if (job?.estimateId) {
    const lead = (await db.select().from(leads).where(eq(leads.estimateId, job.estimateId)).limit(1))[0];
    if (lead) await db.update(leads).set({ stageKey: appt ? "scheduled" : "deposit_paid", stageChangedAt: new Date() }).where(eq(leads.id, lead.id));
  }
  if (!appt) return null;
  try {
    await db.update(appointments).set({ status: "confirmed", holdExpiresAt: null, updatedAt: new Date() }).where(eq(appointments.id, appt.id));
  } catch (err) {
    if (pgErrorCode(err) === "23P01") {
      // The hold expired and the slot was taken: keep the payment, flag for staff rescheduling.
      await logActivity(db, { orgId, type: "appointment.conflict", summary: "Deposit received after hold expired and the slot was re-booked — reschedule needed.", customerId: appt.customerId, jobId: appt.jobId });
      return null;
    }
    throw err;
  }
  await emitEvent(db, { orgId, type: "appointment.confirmed", entityType: "appointment", entityId: appt.id, payload: { appointmentId: appt.id, customerId: appt.customerId, vehicleId: appt.vehicleId, jobId: appt.jobId, locationId: appt.locationId } });
  return appt;
}

export async function cancelAppointment(db: DbOrTx, orgId: string, appointmentId: string, reason: string, opts: { byCustomer: boolean; actorId?: string | null }) {
  const [appt] = await db.select({ a: appointments, l: locations }).from(appointments).innerJoin(locations, eq(locations.id, appointments.locationId)).where(and(eq(appointments.id, appointmentId), eq(appointments.orgId, orgId))).limit(1);
  if (!appt) throw notFound("Appointment");
  if (!ACTIVE_APPOINTMENT.includes(appt.a.status)) throw conflict("This appointment can no longer be cancelled.");
  if (opts.byCustomer) {
    const { getSetting } = await import("@/lib/settings");
    const policies = await getSetting(db, orgId, "policies");
    const hours = (appt.a.startsAt.getTime() - Date.now()) / 3600_000;
    if (hours < policies.cancellationHours) throw conflict(`Online cancellation closes ${policies.cancellationHours} hours before the appointment. Please call the shop.`);
    if (["checked_in", "in_progress"].includes(appt.a.status)) throw conflict("This appointment is already in progress.");
  }
  await db.update(appointments).set({ status: "cancelled", cancelReason: reason, cancelledAt: new Date(), updatedAt: new Date() }).where(eq(appointments.id, appt.a.id));
  if (appt.a.jobId) {
    await db.update(jobs).set({ appointmentId: null, scheduledStart: null, scheduledEnd: null, status: "pending", updatedAt: new Date() }).where(and(eq(jobs.id, appt.a.jobId), inArray(jobs.status, ["scheduled", "awaiting_deposit"])));
  }
  await logActivity(db, { orgId, type: "appointment.cancelled", summary: `Appointment cancelled${opts.byCustomer ? " by customer" : ""}: ${reason}`, customerId: appt.a.customerId, jobId: appt.a.jobId, userId: opts.actorId });
  await emitEvent(db, { orgId, type: "appointment.cancelled", entityType: "appointment", entityId: appt.a.id, payload: { appointmentId: appt.a.id, customerId: appt.a.customerId, jobId: appt.a.jobId, byCustomer: opts.byCustomer } });
}

export async function rescheduleAppointment(db: DbOrTx, orgId: string, appointmentId: string, startsAt: Date, opts: { byCustomer: boolean; actorId?: string | null; bayId?: string | null; technicianId?: string | null }) {
  const [appt] = await db.select().from(appointments).where(and(eq(appointments.id, appointmentId), eq(appointments.orgId, orgId))).limit(1);
  if (!appt) throw notFound("Appointment");
  if (!["confirmed", "pending_deposit"].includes(appt.status)) throw conflict("Only upcoming appointments can be rescheduled.");
  const loc = await locationOrThrow(db, orgId, appt.locationId);
  if (opts.byCustomer) {
    const { getSetting } = await import("@/lib/settings");
    const policies = await getSetting(db, orgId, "policies");
    if ((appt.startsAt.getTime() - Date.now()) / 3600_000 < policies.cancellationHours) throw conflict(`Online rescheduling closes ${policies.cancellationHours} hours before the appointment. Please call the shop.`);
  }
  const duration = Math.round((appt.endsAt.getTime() - appt.startsAt.getTime()) / 60000);
  let bayId = opts.bayId ?? null;
  let technicianId = opts.technicianId ?? null;
  if (!opts.bayId || !opts.technicianId) {
    const { slots } = await getAvailability(db, orgId, { locationId: loc.id, dateKey: zonedDateKey(startsAt, loc.timezone), durationMin: duration, excludeAppointmentId: appt.id, needsBay: appt.bayId !== null });
    const slot = slots.find((s) => s.start.getTime() === startsAt.getTime());
    if (!slot && opts.byCustomer) throw conflict("That time is not available.");
    bayId = opts.bayId ?? slot?.bayId ?? appt.bayId;
    technicianId = opts.technicianId ?? slot?.technicianId ?? appt.technicianId;
  }
  if (!startsAt || Number.isNaN(startsAt.getTime())) throw badRequest("Invalid time.");
  try {
    await db.update(appointments).set({ startsAt, endsAt: addMinutes(startsAt, duration), bayId, technicianId, reminderSentAt: null, updatedAt: new Date() }).where(eq(appointments.id, appt.id));
  } catch (err) {
    if (pgErrorCode(err) === "23P01") throw conflict("That time overlaps another booking for the same bay or technician.");
    throw err;
  }
  if (appt.jobId) await db.update(jobs).set({ scheduledStart: startsAt, scheduledEnd: addMinutes(startsAt, duration), bayId, updatedAt: new Date() }).where(eq(jobs.id, appt.jobId));
  await logActivity(db, { orgId, type: "appointment.rescheduled", summary: `Appointment moved to ${startsAt.toISOString()}${opts.byCustomer ? " by customer" : ""}`, customerId: appt.customerId, jobId: appt.jobId, userId: opts.actorId });
}
