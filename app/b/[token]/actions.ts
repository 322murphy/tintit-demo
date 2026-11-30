"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { clientIp } from "@/lib/auth/session";
import { issueToken } from "@/lib/auth/tokens";
import { rateLimit } from "@/lib/rate-limit";
import { runAction, zf, type ActionState } from "@/lib/action";
import { AppError, errorMessage } from "@/lib/errors";
import { cancelAppointment, rescheduleAppointment } from "@/lib/services/booking";
import { loadBookingDoc } from "@/lib/services/portal";
import { bookingDates, bookingSlots } from "@/lib/services/quote-flow";
import { kickJobs } from "@/lib/jobs-runner";

async function booking(token: string) {
  const db = await getDb();
  const doc = await loadBookingDoc(db, token);
  if (!doc) throw new AppError("This booking link has expired. Contact us for help.", "not_found");
  const a = doc.appointment;
  return { db, doc, q: { locationId: a.locationId, durationMin: Math.round((a.endsAt.getTime() - a.startsAt.getTime()) / 60000), needsBay: a.bayId !== null, excludeAppointmentId: a.id } };
}

export async function loadRescheduleDates(token: string) {
  try {
    if (!rateLimit(`resched-slots:${await clientIp()}`, 90, 60).ok) throw new AppError("Too many requests — please wait a moment.", "rate_limited");
    const { db, doc, q } = await booking(token);
    return { ok: true as const, ...(await bookingDates(db, doc.orgId, q, 14)) };
  } catch (err) {
    return { ok: false as const, error: errorMessage(err) };
  }
}

export async function loadRescheduleSlots(token: string, dateKey: string) {
  try {
    if (!rateLimit(`resched-slots:${await clientIp()}`, 90, 60).ok) throw new AppError("Too many requests — please wait a moment.", "rate_limited");
    const key = zf.date().parse(dateKey);
    const { db, doc, q } = await booking(token);
    return { ok: true as const, ...(await bookingSlots(db, doc.orgId, { ...q, dateKey: key })) };
  } catch (err) {
    return { ok: false as const, error: errorMessage(err) };
  }
}

export async function rescheduleBooking(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ token: z.string().min(16).max(128), startsAt: z.string().datetime({ message: "Choose a new time" }) }), form, async (input) => {
    if (!rateLimit(`resched:${await clientIp()}`, 8, 10 * 60).ok) throw new AppError("Too many attempts. Please call us.", "rate_limited");
    const { db, doc } = await booking(input.token);
    await db.transaction(async (tx) => rescheduleAppointment(tx, doc.orgId, doc.appointment.id, new Date(input.startsAt), { byCustomer: true }));
    revalidatePath(`/b/${input.token}`);
    return { message: "Your appointment has been moved." };
  });
}

/** Unpaid deposit on a booking: issue an invoice link only when the customer asks to pay. */
export async function payDepositFromBooking(form: FormData) {
  const token = String(form.get("token") ?? "");
  const db = await getDb();
  const doc = await loadBookingDoc(db, token);
  if (!doc?.deposit || doc.depositBalanceCents <= 0) redirect(`/b/${encodeURIComponent(token)}`);
  const inv = await issueToken(db, { orgId: doc.orgId, scope: "invoice", entityId: doc.deposit.id, customerId: doc.deposit.customerId });
  redirect(`/i/${inv}`);
}

export async function cancelBooking(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ token: z.string().min(16).max(128), reason: zf.req("A reason", 500) }), form, async (input) => {
    if (!rateLimit(`cancel:${await clientIp()}`, 5, 10 * 60).ok) throw new AppError("Too many attempts. Please call us.", "rate_limited");
    const { db, doc } = await booking(input.token);
    await db.transaction(async (tx) => cancelAppointment(tx, doc.orgId, doc.appointment.id, input.reason, { byCustomer: true }));
    kickJobs();
    revalidatePath(`/b/${input.token}`);
    return { message: "Your appointment has been cancelled." };
  });
}
