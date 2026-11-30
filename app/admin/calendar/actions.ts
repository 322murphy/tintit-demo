"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, type DbOrTx } from "@/lib/db";
import { appointments, customers, installationBays, jobs, locations, properties, vehicles, waitlistEntries } from "@/lib/db/schema";
import { staffAction, canAccessLocation, type Ctx } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { cancelAppointment, createAppointment, rescheduleAppointment } from "@/lib/services/booking";
import { addToWaitlist, closuresBetween, confirmAppointment, markNoShow, setWaitlistStatus, staffSlots, techniciansAt } from "@/lib/services/calendar";
import { addDaysToKey, zonedToUtc } from "@/lib/dates";
import { AppError, badRequest, errorMessage, forbidden, notFound } from "@/lib/errors";
import { kickJobs } from "@/lib/jobs-runner";
import { vehicleLabel } from "@/lib/utils";
import { APPOINTMENT_KINDS } from "@/lib/catalog/labels";

const time = () => z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");

async function scopedAppointment(db: DbOrTx, ctx: Ctx, id: string) {
  const [row] = await db.select({ a: appointments, l: locations }).from(appointments).innerJoin(locations, eq(locations.id, appointments.locationId)).where(and(eq(appointments.id, id), eq(appointments.orgId, ctx.orgId))).limit(1);
  if (!row) throw notFound("Appointment");
  if (!canAccessLocation(ctx, row.a.locationId)) throw forbidden();
  return row;
}

async function assertResources(db: DbOrTx, ctx: Ctx, locationId: string, bayId: string | null | undefined, technicianId: string | null | undefined) {
  if (bayId) {
    const [bay] = await db.select({ id: installationBays.id }).from(installationBays).where(and(eq(installationBays.id, bayId), eq(installationBays.orgId, ctx.orgId), eq(installationBays.locationId, locationId))).limit(1);
    if (!bay) throw badRequest("That bay is not at this location.", { bayId: "Choose a bay at this location" });
  }
  if (technicianId) {
    const techs = await techniciansAt(db, ctx.orgId, locationId);
    if (!techs.some((t) => t.id === technicianId)) throw badRequest("That technician does not work at this location.", { technicianId: "Choose a technician at this location" });
  }
}

function revalidate(jobId?: string | null) {
  revalidatePath("/admin/calendar");
  if (jobId) revalidatePath(`/admin/jobs/${jobId}`);
}

/** Drag-and-drop reschedule. Returns a plain result so the board can revert on conflict. */
export async function moveAppointment(input: { appointmentId: string; dateKey: string; time: string; bayId?: string | null; technicianId?: string | null }): Promise<{ ok: boolean; error?: string }> {
  try {
    const parsed = z.object({ appointmentId: zf.uuid(), dateKey: zf.date(), time: time(), bayId: z.string().uuid().nullish(), technicianId: z.string().uuid().nullish() }).safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid drop target." };
    const ctx = await staffAction("calendar.update");
    const db = await getDb();
    const { a, l } = await scopedAppointment(db, ctx, parsed.data.appointmentId);
    const bayId = parsed.data.bayId ?? a.bayId;
    const technicianId = parsed.data.technicianId ?? a.technicianId;
    await assertResources(db, ctx, a.locationId, parsed.data.bayId, parsed.data.technicianId);
    const startsAt = zonedToUtc(parsed.data.dateKey, parsed.data.time, l.timezone);
    await db.transaction(async (tx) => rescheduleAppointment(tx, ctx.orgId, a.id, startsAt, { byCustomer: false, actorId: ctx.userId, bayId, technicianId }));
    revalidate(a.jobId);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof AppError ? err.message : errorMessage(err) };
  }
}

export async function confirmAppointmentAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ appointmentId: zf.uuid(), reason: zf.req("Reason", 500) }), form, async ({ appointmentId, reason }) => {
    const ctx = await staffAction(["calendar.update", "calendar.approve"]);
    const db = await getDb();
    const { a } = await scopedAppointment(db, ctx, appointmentId);
    await db.transaction(async (tx) => confirmAppointment(tx, ctx, a.id, reason));
    kickJobs();
    revalidate(a.jobId);
    return { message: "Appointment confirmed. The override was recorded in the audit log." };
  });
}

export async function rescheduleAppointmentAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ appointmentId: zf.uuid(), date: zf.date(), time: time(), bayId: zf.optUuid(), technicianId: zf.optUuid() }), form, async (i) => {
    const ctx = await staffAction("calendar.update");
    const db = await getDb();
    const { a, l } = await scopedAppointment(db, ctx, i.appointmentId);
    await assertResources(db, ctx, a.locationId, i.bayId, i.technicianId);
    const startsAt = zonedToUtc(i.date, i.time, l.timezone);
    await db.transaction(async (tx) => rescheduleAppointment(tx, ctx.orgId, a.id, startsAt, { byCustomer: false, actorId: ctx.userId, bayId: i.bayId ?? a.bayId, technicianId: i.technicianId ?? a.technicianId }));
    revalidate(a.jobId);
    return { message: "Appointment rescheduled." };
  });
}

export async function cancelAppointmentAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ appointmentId: zf.uuid(), reason: zf.req("Reason", 500) }), form, async ({ appointmentId, reason }) => {
    const ctx = await staffAction("calendar.update");
    const db = await getDb();
    const { a } = await scopedAppointment(db, ctx, appointmentId);
    await db.transaction(async (tx) => cancelAppointment(tx, ctx.orgId, a.id, reason, { byCustomer: false, actorId: ctx.userId }));
    kickJobs();
    revalidate(a.jobId);
    return { message: "Appointment cancelled." };
  });
}

export async function noShowAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ appointmentId: zf.uuid(), note: zf.optStr(500) }), form, async ({ appointmentId, note }) => {
    const ctx = await staffAction("calendar.update");
    const db = await getDb();
    const { a } = await scopedAppointment(db, ctx, appointmentId);
    await db.transaction(async (tx) => markNoShow(tx, ctx, a.id, note));
    revalidate(a.jobId);
    return { message: "Marked as a no-show." };
  });
}

const createSchema = z.object({
  customerId: z.string().uuid("Choose a customer"),
  vehicleId: zf.optUuid(),
  propertyId: zf.optUuid(),
  jobId: zf.optUuid(),
  kind: z.enum(["install", "consultation", "site_inspection", "warranty_inspection", "mobile_install"]),
  locationId: zf.uuid(),
  date: zf.date(),
  time: time(),
  durationMin: zf.int(15, 720),
  bayId: zf.optUuid(),
  technicianId: zf.optUuid(),
  isMobile: zf.bool(),
  address: zf.optStr(300),
  title: zf.optStr(200),
  notes: zf.optStr(2000),
});

export async function createAppointmentAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(createSchema, form, async (i) => {
    const ctx = await staffAction("calendar.create");
    if (!canAccessLocation(ctx, i.locationId)) throw forbidden();
    const mobile = i.isMobile || i.kind === "mobile_install";
    if (mobile && !i.address) throw badRequest("Enter the service address for a mobile visit.", { address: "Address required for mobile installs" });
    const db = await getDb();
    const [loc] = await db.select().from(locations).where(and(eq(locations.id, i.locationId), eq(locations.orgId, ctx.orgId))).limit(1);
    if (!loc) throw notFound("Location");
    const [cust] = await db.select().from(customers).where(and(eq(customers.id, i.customerId), eq(customers.orgId, ctx.orgId))).limit(1);
    if (!cust) throw notFound("Customer");
    const veh = i.vehicleId ? (await db.select().from(vehicles).where(and(eq(vehicles.id, i.vehicleId), eq(vehicles.customerId, cust.id))).limit(1))[0] : null;
    if (i.vehicleId && !veh) throw badRequest("That vehicle belongs to another customer.", { vehicleId: "Invalid vehicle" });
    const prop = i.propertyId ? (await db.select().from(properties).where(and(eq(properties.id, i.propertyId), eq(properties.customerId, cust.id))).limit(1))[0] : null;
    if (i.propertyId && !prop) throw badRequest("That property belongs to another customer.", { propertyId: "Invalid property" });
    if (i.jobId) {
      const [job] = await db.select().from(jobs).where(and(eq(jobs.id, i.jobId), eq(jobs.orgId, ctx.orgId))).limit(1);
      if (!job || job.customerId !== cust.id) throw badRequest("That job belongs to another customer.", { jobId: "Invalid job" });
      if (job.locationId !== loc.id) throw badRequest(`Job ${job.number} is assigned to another location. Book it there.`, { locationId: "Use the job's location" });
      if (!["pending", "awaiting_deposit", "scheduled"].includes(job.status)) throw badRequest(`Job ${job.number} is already in progress.`, { jobId: "Job already in progress" });
      if (job.appointmentId) {
        const [existing] = await db.select({ status: appointments.status }).from(appointments).where(eq(appointments.id, job.appointmentId)).limit(1);
        if (existing && ["hold", "pending_deposit", "confirmed"].includes(existing.status)) throw badRequest(`Job ${job.number} already has an upcoming appointment — reschedule that one instead.`, { jobId: "Already booked" });
      }
    }
    const closed = await closuresBetween(db, ctx.orgId, loc.id, i.date, addDaysToKey(i.date, 1));
    if (closed.length) throw badRequest(`${loc.name} is closed on ${i.date}: ${closed[0].reason}`, { date: "Closed" });
    await assertResources(db, ctx, loc.id, i.bayId, i.technicianId);

    const kindLabel = APPOINTMENT_KINDS.find((k) => k.value === i.kind)?.label ?? "Appointment";
    const subject = veh ? vehicleLabel(veh) : prop?.name ?? null;
    const title = i.title ?? (subject ? `${subject} — ${kindLabel}` : kindLabel);
    const startsAt = zonedToUtc(i.date, i.time, loc.timezone);
    const appt = await db.transaction(async (tx) => {
      const created = await createAppointment(
        tx,
        ctx.orgId,
        {
          locationId: loc.id,
          startsAt,
          durationMin: i.durationMin,
          customerId: cust.id,
          vehicleId: veh?.id ?? null,
          propertyId: prop?.id ?? null,
          jobId: i.jobId,
          title,
          kind: mobile && i.kind === "install" ? "mobile_install" : i.kind,
          createdVia: "staff",
          depositCents: 0,
          notes: i.notes,
          bayId: mobile ? null : i.bayId,
          technicianId: i.technicianId,
          needsBay: !mobile && !["site_inspection", "consultation"].includes(i.kind),
        },
        ctx.userId,
      );
      if (mobile) await tx.update(appointments).set({ isMobile: true, address: i.address, bayId: null }).where(eq(appointments.id, created.id));
      return created;
    });
    kickJobs();
    revalidate(i.jobId);
    return { message: "Appointment booked.", data: { id: appt.id, redirect: `/admin/calendar?view=day&date=${i.date}&loc=${loc.id}` } };
  });
}

export async function findSlotsAction(input: { locationId: string; date: string; durationMin: number; needsBay: boolean }) {
  try {
    const parsed = z.object({ locationId: zf.uuid(), date: zf.date(), durationMin: z.number().int().min(15).max(720), needsBay: z.boolean() }).safeParse(input);
    if (!parsed.success) return { ok: false as const, error: "Choose a location, date and duration first." };
    const ctx = await staffAction("calendar.create");
    if (!canAccessLocation(ctx, parsed.data.locationId)) throw forbidden();
    const db = await getDb();
    const res = await staffSlots(db, ctx.orgId, { locationId: parsed.data.locationId, dateKey: parsed.data.date, durationMin: parsed.data.durationMin, needsBay: parsed.data.needsBay });
    return { ok: true as const, timezone: res.location.timezone, closures: res.closures.map((c) => c.reason), slots: res.slots };
  } catch (err) {
    return { ok: false as const, error: errorMessage(err) };
  }
}

export async function addWaitlistAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({ locationId: zf.uuid(), customerId: z.string().uuid("Choose a customer"), service: zf.req("Service", 200), preferredDates: zf.optStr(300), notes: zf.optStr(1000) }),
    form,
    async (i) => {
      const ctx = await staffAction("calendar.create");
      if (!canAccessLocation(ctx, i.locationId)) throw forbidden();
      const db = await getDb();
      await addToWaitlist(db, ctx, i);
      revalidatePath("/admin/calendar");
      return { message: "Added to the waitlist." };
    },
  );
}

export async function setWaitlistStatusAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ entryId: zf.uuid(), status: z.enum(["waiting", "offered", "booked", "removed"]) }), form, async ({ entryId, status }) => {
    const ctx = await staffAction("calendar.update");
    const db = await getDb();
    const [entry] = await db.select().from(waitlistEntries).where(and(eq(waitlistEntries.id, entryId), eq(waitlistEntries.orgId, ctx.orgId))).limit(1);
    if (!entry) throw notFound("Waitlist entry");
    if (!canAccessLocation(ctx, entry.locationId)) throw forbidden();
    await setWaitlistStatus(db, ctx, entryId, status);
    revalidatePath("/admin/calendar");
    return { message: `Marked ${status}.` };
  });
}
