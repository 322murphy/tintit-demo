import { and, asc, eq, gte, inArray, isNull, lt, or } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import {
  appointments,
  closures,
  customers,
  employeeProfiles,
  installationBays,
  jobs,
  locationMemberships,
  locations,
  properties,
  roles,
  timeOffRequests,
  users,
  vehicles,
  waitlistEntries,
} from "@/lib/db/schema";
import { badRequest, conflict, notFound, pgErrorCode } from "@/lib/errors";
import { customerName, initials, vehicleLabel } from "@/lib/utils";
import { addDaysToKey, addMinutes, startOfZonedDay } from "@/lib/dates";
import { computeSlots } from "@/lib/scheduling/availability";
import { emitEvent } from "./automation";
import { ACTIVE_APPOINTMENT } from "./booking";
import { audit, logActivity } from "./core";

/** Installers who can work at a location: membership at the location or an all-locations role. */
export async function techniciansAt(db: DbOrTx, orgId: string, locationId: string) {
  const rows = await db
    .select({ id: users.id, name: users.name, color: employeeProfiles.color, allLocations: roles.allLocations })
    .from(users)
    .innerJoin(employeeProfiles, eq(employeeProfiles.userId, users.id))
    .leftJoin(roles, and(eq(roles.orgId, users.orgId), eq(roles.key, users.roleKey)))
    .where(and(eq(users.orgId, orgId), eq(users.isActive, true), eq(users.kind, "staff"), eq(employeeProfiles.isInstaller, true)))
    .orderBy(asc(users.name));
  const members = await db.select({ userId: locationMemberships.userId }).from(locationMemberships).where(eq(locationMemberships.locationId, locationId));
  const ids = new Set(members.map((m) => m.userId));
  return rows.filter((r) => ids.has(r.id) || r.allLocations).map((r) => ({ id: r.id, name: r.name, color: r.color, initials: initials(r.name) }));
}

export async function baysAt(db: DbOrTx, orgId: string, locationId: string) {
  return db
    .select({ id: installationBays.id, name: installationBays.name, capabilities: installationBays.capabilities })
    .from(installationBays)
    .where(and(eq(installationBays.orgId, orgId), eq(installationBays.locationId, locationId), eq(installationBays.isActive, true)))
    .orderBy(asc(installationBays.position), asc(installationBays.name));
}

export type CalendarAppointment = Awaited<ReturnType<typeof calendarAppointments>>[number];

/** Appointments overlapping [from, to) at a location, with display fields resolved. */
export async function calendarAppointments(db: DbOrTx, orgId: string, locationId: string, from: Date, to: Date, opts: { includeCancelled?: boolean } = {}) {
  const statuses = opts.includeCancelled
    ? undefined
    : inArray(appointments.status, ["hold", "pending_deposit", "confirmed", "checked_in", "in_progress", "completed", "no_show"]);
  const rows = await db
    .select({ a: appointments, c: customers, v: vehicles, p: properties, j: { id: jobs.id, number: jobs.number, status: jobs.status }, tech: { name: users.name }, bay: { name: installationBays.name }, color: employeeProfiles.color })
    .from(appointments)
    .leftJoin(customers, eq(customers.id, appointments.customerId))
    .leftJoin(vehicles, eq(vehicles.id, appointments.vehicleId))
    .leftJoin(properties, eq(properties.id, appointments.propertyId))
    .leftJoin(jobs, eq(jobs.id, appointments.jobId))
    .leftJoin(users, eq(users.id, appointments.technicianId))
    .leftJoin(employeeProfiles, eq(employeeProfiles.userId, appointments.technicianId))
    .leftJoin(installationBays, eq(installationBays.id, appointments.bayId))
    .where(and(eq(appointments.orgId, orgId), eq(appointments.locationId, locationId), lt(appointments.startsAt, to), gte(appointments.endsAt, from), statuses))
    .orderBy(asc(appointments.startsAt));
  return rows.map((r) => ({
    id: r.a.id,
    status: r.a.status,
    kind: r.a.kind,
    title: r.a.title,
    startsAt: r.a.startsAt.toISOString(),
    endsAt: r.a.endsAt.toISOString(),
    holdExpiresAt: r.a.holdExpiresAt?.toISOString() ?? null,
    bayId: r.a.bayId,
    bayName: r.bay?.name ?? null,
    technicianId: r.a.technicianId,
    technicianName: r.tech?.name ?? null,
    technicianInitials: r.tech?.name ? initials(r.tech.name) : null,
    technicianColor: r.color ?? null,
    customerId: r.a.customerId,
    customerName: r.c ? customerName(r.c) : null,
    customerPhone: r.c?.phone ?? null,
    vehicle: r.v ? vehicleLabel(r.v) : null,
    property: r.p ? r.p.name : null,
    jobId: r.j?.id ?? r.a.jobId,
    jobNumber: r.j?.number ?? null,
    jobStatus: r.j?.status ?? null,
    notes: r.a.notes,
    isMobile: r.a.isMobile,
    address: r.a.address,
    depositCents: r.a.depositCents,
    createdVia: r.a.createdVia,
    cancelReason: r.a.cancelReason,
  }));
}

export async function closuresBetween(db: DbOrTx, orgId: string, locationId: string, fromKey: string, toKey: string) {
  return db
    .select()
    .from(closures)
    .where(and(eq(closures.orgId, orgId), or(isNull(closures.locationId), eq(closures.locationId, locationId)), gte(closures.date, fromKey), lt(closures.date, toKey)))
    .orderBy(asc(closures.date));
}

async function loadAppointment(db: DbOrTx, orgId: string, appointmentId: string) {
  const [appt] = await db.select().from(appointments).where(and(eq(appointments.id, appointmentId), eq(appointments.orgId, orgId))).limit(1);
  if (!appt) throw notFound("Appointment");
  return appt;
}

/**
 * Staff confirmation. Confirming a pending-deposit booking skips the deposit
 * gate, so it is audited with the reason supplied by the approver.
 */
export async function confirmAppointment(db: DbOrTx, actor: { orgId: string; userId: string }, appointmentId: string, reason: string | null) {
  const appt = await loadAppointment(db, actor.orgId, appointmentId);
  if (!["hold", "pending_deposit"].includes(appt.status)) throw conflict("Only held or pending-deposit appointments need confirmation.");
  if (!reason?.trim()) throw badRequest("Give a reason for confirming without a paid deposit.", { reason: "Reason required" });
  try {
    await db.update(appointments).set({ status: "confirmed", holdExpiresAt: null, updatedAt: new Date() }).where(eq(appointments.id, appt.id));
  } catch (err) {
    if (pgErrorCode(err) === "23P01") throw conflict("That time now overlaps another booking. Reschedule it first.");
    throw err;
  }
  if (appt.jobId) await db.update(jobs).set({ status: "scheduled", updatedAt: new Date() }).where(and(eq(jobs.id, appt.jobId), eq(jobs.status, "awaiting_deposit")));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "appointment.confirm_override", entityType: "appointment", entityId: appt.id, summary: `Confirmed ${appt.title} without a paid deposit`, before: { status: appt.status }, after: { status: "confirmed" }, reason });
  await logActivity(db, { orgId: actor.orgId, type: "appointment.confirmed", summary: `Appointment confirmed by staff (deposit not received): ${reason}`, customerId: appt.customerId, jobId: appt.jobId, userId: actor.userId });
  await emitEvent(db, { orgId: actor.orgId, type: "appointment.confirmed", entityType: "appointment", entityId: appt.id, payload: { appointmentId: appt.id, customerId: appt.customerId, vehicleId: appt.vehicleId, jobId: appt.jobId, locationId: appt.locationId }, actorId: actor.userId });
}

export async function markNoShow(db: DbOrTx, actor: { orgId: string; userId: string }, appointmentId: string, note: string | null) {
  const appt = await loadAppointment(db, actor.orgId, appointmentId);
  if (!["confirmed", "pending_deposit", "hold"].includes(appt.status)) throw conflict("Only upcoming appointments can be marked as a no-show.");
  if (appt.startsAt.getTime() > Date.now()) throw conflict("This appointment has not started yet.");
  await db.update(appointments).set({ status: "no_show", updatedAt: new Date() }).where(eq(appointments.id, appt.id));
  if (appt.jobId) {
    await db
      .update(jobs)
      .set({ appointmentId: null, scheduledStart: null, scheduledEnd: null, status: "pending", updatedAt: new Date() })
      .where(and(eq(jobs.id, appt.jobId), inArray(jobs.status, ["scheduled", "awaiting_deposit"])));
  }
  await logActivity(db, { orgId: actor.orgId, type: "appointment.no_show", summary: `No-show: ${appt.title}`, body: note, customerId: appt.customerId, jobId: appt.jobId, userId: actor.userId });
}

/**
 * Open slots for staff booking. Same resource rules as online availability
 * (hours, closures, buffers, bay/technician conflicts, time off) but without
 * the online lead-time window, so staff can fill same-day gaps.
 */
export async function staffSlots(db: DbOrTx, orgId: string, q: { locationId: string; dateKey: string; durationMin: number; needsBay: boolean }) {
  const [loc] = await db.select().from(locations).where(and(eq(locations.id, q.locationId), eq(locations.orgId, orgId))).limit(1);
  if (!loc) throw notFound("Location");
  const rules = loc.bookingRules;
  const dayStart = startOfZonedDay(q.dateKey, loc.timezone);
  const dayEnd = startOfZonedDay(addDaysToKey(q.dateKey, 1), loc.timezone);
  const bays = await baysAt(db, orgId, loc.id);
  const techIds = (await techniciansAt(db, orgId, loc.id)).map((t) => t.id);
  const profiles = techIds.length ? await db.select({ id: users.id, name: users.name, skills: employeeProfiles.skills, hours: employeeProfiles.workingHours }).from(users).innerJoin(employeeProfiles, eq(employeeProfiles.userId, users.id)).where(inArray(users.id, techIds)) : [];
  const appts = await db
    .select()
    .from(appointments)
    .where(and(eq(appointments.orgId, orgId), inArray(appointments.status, ACTIVE_APPOINTMENT), lt(appointments.startsAt, dayEnd), gte(appointments.endsAt, addMinutes(dayStart, -rules.bufferMin))));
  const off = techIds.length
    ? await db.select().from(timeOffRequests).where(and(inArray(timeOffRequests.userId, techIds), eq(timeOffRequests.status, "approved"), lt(timeOffRequests.startsAt, dayEnd), gte(timeOffRequests.endsAt, dayStart)))
    : [];
  const closed = await closuresBetween(db, orgId, loc.id, q.dateKey, addDaysToKey(q.dateKey, 1));
  const withBuffer = (a: { startsAt: Date; endsAt: Date }) => ({ start: a.startsAt, end: addMinutes(a.endsAt, rules.bufferMin) });
  const slots = computeSlots({
    dateKey: q.dateKey,
    timeZone: loc.timezone,
    hours: loc.hours,
    closedDates: closed.map((c) => c.date),
    durationMin: q.durationMin,
    bufferMin: rules.bufferMin,
    slotIntervalMin: rules.slotIntervalMin,
    leadTimeHours: 0,
    now: new Date(),
    bays: bays.map((b) => ({ id: b.id, capabilities: b.capabilities, busy: appts.filter((a) => a.bayId === b.id).map(withBuffer) })),
    technicians: profiles.map((t) => ({
      id: t.id,
      skills: t.skills,
      hours: Object.keys(t.hours).length ? t.hours : loc.hours,
      busy: [...appts.filter((a) => a.technicianId === t.id).map(withBuffer), ...off.filter((o) => o.userId === t.id).map((o) => ({ start: o.startsAt, end: o.endsAt }))],
    })),
    needsBay: q.needsBay,
  });
  const names = new Map<string, string>([...bays.map((b) => [b.id, b.name] as const), ...profiles.map((p) => [p.id, p.name] as const)]);
  return {
    location: loc,
    closures: closed,
    slots: slots.map((s) => ({ startsAt: s.start.toISOString(), bayId: s.bayId, bayName: s.bayId ? (names.get(s.bayId) ?? null) : null, technicianId: s.technicianId, technicianName: s.technicianId ? (names.get(s.technicianId) ?? null) : null })),
  };
}

/* ───────────────────────────── Waitlist ───────────────────────────── */

export async function waitlistFor(db: DbOrTx, orgId: string, locationId: string) {
  return db
    .select({ w: waitlistEntries, c: { id: customers.id, firstName: customers.firstName, lastName: customers.lastName, companyName: customers.companyName, phone: customers.phone } })
    .from(waitlistEntries)
    .leftJoin(customers, eq(customers.id, waitlistEntries.customerId))
    .where(and(eq(waitlistEntries.orgId, orgId), or(eq(waitlistEntries.locationId, locationId), isNull(waitlistEntries.locationId)), inArray(waitlistEntries.status, ["waiting", "offered"])))
    .orderBy(asc(waitlistEntries.createdAt));
}

export async function addToWaitlist(db: DbOrTx, actor: { orgId: string; userId: string }, input: { locationId: string; customerId: string; service: string; preferredDates?: string | null; notes?: string | null }) {
  const [c] = await db.select({ id: customers.id }).from(customers).where(and(eq(customers.id, input.customerId), eq(customers.orgId, actor.orgId))).limit(1);
  if (!c) throw notFound("Customer");
  const [loc] = await db.select({ id: locations.id }).from(locations).where(and(eq(locations.id, input.locationId), eq(locations.orgId, actor.orgId))).limit(1);
  if (!loc) throw notFound("Location");
  const [row] = await db.insert(waitlistEntries).values({ orgId: actor.orgId, locationId: loc.id, customerId: c.id, service: input.service, preferredDates: input.preferredDates ?? null, notes: input.notes ?? null }).returning();
  await logActivity(db, { orgId: actor.orgId, type: "waitlist.added", summary: `Added to waitlist: ${input.service}`, customerId: c.id, userId: actor.userId });
  return row;
}

export async function setWaitlistStatus(db: DbOrTx, actor: { orgId: string; userId: string }, entryId: string, status: "waiting" | "offered" | "booked" | "removed") {
  const [row] = await db.update(waitlistEntries).set({ status }).where(and(eq(waitlistEntries.id, entryId), eq(waitlistEntries.orgId, actor.orgId))).returning();
  if (!row) throw notFound("Waitlist entry");
  await logActivity(db, { orgId: actor.orgId, type: "waitlist.status", summary: `Waitlist (${row.service}): ${status}`, customerId: row.customerId, userId: actor.userId });
  return row;
}
