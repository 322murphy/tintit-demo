"use server";

import { redirect } from "next/navigation";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { appointments, customers, properties } from "@/lib/db/schema";
import { clientIp, getCtx } from "@/lib/auth/session";
import { issueToken } from "@/lib/auth/tokens";
import { rateLimit } from "@/lib/rate-limit";
import { runAction, zf, type ActionState } from "@/lib/action";
import { AppError, badRequest, errorMessage } from "@/lib/errors";
import { getPublicOrg } from "@/lib/services/core";
import { createAppointment } from "@/lib/services/booking";
import { startCheckout } from "@/lib/services/billing";
import { captureLead, findOrCreateCustomer } from "@/lib/services/customers";
import { bookableLocations, bookingDates, bookingSlots, estimateBookingContext } from "@/lib/services/quote-flow";
import { paymentProvider } from "@/lib/integrations/payments";
import { kickJobs } from "@/lib/jobs-runner";
import { vehicleLabel } from "@/lib/utils";

const modeSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("estimate"), token: z.string().min(16).max(128) }),
  z.object({ mode: z.literal("consultation"), locationId: z.string().uuid() }),
]);

type Mode = z.infer<typeof modeSchema>;

/** Duration and resources always come from the server, never from the browser. */
async function slotQuery(mode: Mode) {
  const db = await getDb();
  if (mode.mode === "estimate") {
    const ctx = await estimateBookingContext(db, mode.token);
    if (ctx.kind !== "ok") throw new AppError("This booking link is no longer valid.", "not_found");
    return { db, orgId: ctx.orgId, q: { locationId: ctx.location.id, durationMin: ctx.durationMin, needsBay: true } };
  }
  const org = await getPublicOrg(db);
  const loc = (await bookableLocations(db, org.id)).find((l) => l.id === mode.locationId);
  if (!loc) throw new AppError("That studio isn't taking online bookings.", "not_found");
  return { db, orgId: org.id, q: { locationId: loc.id, durationMin: 60, needsBay: false } };
}

async function throttle() {
  if (!rateLimit(`book-slots:${await clientIp()}`, 90, 60).ok) throw new AppError("Too many requests — please wait a moment.", "rate_limited");
}

export async function loadBookingDates(raw: unknown) {
  try {
    await throttle();
    const { db, orgId, q } = await slotQuery(modeSchema.parse(raw));
    return { ok: true as const, ...(await bookingDates(db, orgId, q, 14)) };
  } catch (err) {
    return { ok: false as const, error: errorMessage(err) };
  }
}

export async function loadBookingSlots(raw: unknown) {
  try {
    await throttle();
    const parsed = z.object({ dateKey: zf.date() }).passthrough().parse(raw);
    const { db, orgId, q } = await slotQuery(modeSchema.parse(raw));
    return { ok: true as const, ...(await bookingSlots(db, orgId, { ...q, dateKey: parsed.dateKey })) };
  } catch (err) {
    return { ok: false as const, error: errorMessage(err) };
  }
}

function checkoutUrl(checkout: { provider: "stripe" | "sandbox"; url: string }, returnToken: string) {
  return checkout.provider === "sandbox" ? `${checkout.url}?return=${encodeURIComponent(returnToken)}` : checkout.url;
}

const confirmSchema = z.object({
  mode: z.enum(["estimate", "consultation"]),
  token: z.string().max(128).optional(),
  locationId: zf.optUuid(),
  startsAt: z.string().datetime({ message: "Choose a time" }),
  agree: zf.bool(),
  propertyKind: z.enum(["residential", "commercial"]).optional(),
  firstName: zf.optStr(80),
  lastName: zf.optStr(80),
  companyName: zf.optStr(120),
  email: zf.email(),
  phone: zf.optStr(30),
  line1: zf.optStr(200),
  city: zf.optStr(80),
  state: zf.optStr(40),
  postalCode: zf.optStr(20),
  notes: zf.optStr(1000),
});

export async function confirmBooking(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(confirmSchema, form, async (input) => {
    if (!input.agree) throw badRequest("Please accept the booking terms and cancellation policy.", { agree: "Required to book" });
    const ip = await clientIp();
    if (!rateLimit(`book:${ip}`, 8, 10 * 60).ok) throw new AppError("Too many booking attempts. Please wait a few minutes or call us.", "rate_limited");
    const startsAt = new Date(input.startsAt);
    const db = await getDb();

    if (input.mode === "estimate") {
      const ctx = await estimateBookingContext(db, input.token);
      if (ctx.kind !== "ok") throw new AppError("This booking link is no longer valid. Contact us for help.", "not_found");
      if (ctx.existing) throw new AppError("You already have an appointment for this estimate.", "conflict");
      if (ctx.jobStarted) throw new AppError("This job is already underway.", "conflict");
      const deposit = ctx.depositDueCents > 0 ? ctx.deposit : null;
      if (deposit && paymentProvider() === "none") throw new AppError("Online deposits aren't available right now. Please call us to book.", "integration");
      const appt = await db.transaction(async (tx) => {
        if (ctx.lapsedIds.length) {
          await tx
            .update(appointments)
            .set({ status: "cancelled", cancelReason: "Deposit hold lapsed — customer rebooked online", cancelledAt: new Date(), updatedAt: new Date() })
            .where(and(eq(appointments.orgId, ctx.orgId), inArray(appointments.id, ctx.lapsedIds)));
        }
        return createAppointment(tx, ctx.orgId, {
          locationId: ctx.location.id,
          startsAt,
          durationMin: ctx.durationMin,
          customerId: ctx.customer.id,
          vehicleId: ctx.estimate.vehicleId,
          propertyId: ctx.estimate.propertyId,
          estimateId: ctx.estimate.id,
          jobId: ctx.job.id,
          leadId: ctx.estimate.leadId,
          title: `${ctx.vehicle ? vehicleLabel(ctx.vehicle) : ctx.estimate.title} — ${ctx.optionName}`.slice(0, 200),
          kind: "install",
          createdVia: "web",
          depositCents: deposit ? ctx.depositDueCents : 0,
        });
      });
      kickJobs();
      if (deposit) {
        const returnToken = await issueToken(db, { orgId: ctx.orgId, scope: "invoice", entityId: deposit.id, customerId: ctx.customer.id });
        const checkout = await startCheckout(db, ctx.orgId, deposit.id, { returnToken });
        redirect(checkoutUrl(checkout, returnToken));
      }
      const booking = await issueToken(db, { orgId: ctx.orgId, scope: "booking", entityId: appt.id, customerId: ctx.customer.id });
      redirect(`/book/confirmed?b=${booking}`);
    }

    const org = await getPublicOrg(db);
    const loc = (await bookableLocations(db, org.id)).find((l) => l.id === input.locationId);
    if (!loc) throw badRequest("Choose a studio.", { locationId: "Choose a studio" });
    const session = await getCtx();
    const signedIn = session?.kind === "customer" && session.customerId && session.orgId === org.id ? session.customerId : null;
    const errors: Record<string, string> = {};
    if (!signedIn) {
      if (!input.firstName) errors.firstName = "First name is required";
      if (!input.lastName) errors.lastName = "Last name is required";
      if (!input.email) errors.email = "Email is required";
      if (!input.phone || input.phone.replace(/\D/g, "").length < 10) errors.phone = "Enter a 10-digit mobile number";
    }
    if (!input.line1) errors.line1 = "Street address is required";
    if (input.propertyKind === "commercial" && !input.companyName) errors.companyName = "Business name is required";
    if (Object.keys(errors).length) throw badRequest("Please fix the highlighted fields.", errors);
    const kind = input.propertyKind ?? "residential";
    const address = [input.line1, input.city, input.state, input.postalCode].filter(Boolean).join(", ");

    const { appt, customerId } = await db.transaction(async (tx) => {
      let customer: typeof customers.$inferSelect | undefined;
      if (signedIn) [customer] = await tx.select().from(customers).where(and(eq(customers.id, signedIn), eq(customers.orgId, org.id))).limit(1);
      if (!customer) {
        ({ customer } = await findOrCreateCustomer(tx, org.id, { firstName: input.firstName, lastName: input.lastName, companyName: input.companyName, email: input.email, phone: input.phone, type: kind, locationId: loc.id, leadSource: "booking" }, { source: "booking", ip }));
      }
      const label = input.companyName || `${customer.lastName ?? customer.firstName ?? "Customer"} ${kind === "commercial" ? "property" : "residence"}`;
      const [property] = await tx.insert(properties).values({ orgId: org.id, customerId: customer.id, name: label.slice(0, 120), kind, addressLine1: input.line1, city: input.city, state: input.state, postalCode: input.postalCode, notes: input.notes }).returning();
      const { lead } = await captureLead(tx, org.id, { customerId: customer.id, title: `${label} — site consultation`, serviceCategory: kind, source: "booking", stageKey: "site_inspection", locationId: loc.id, notes: input.notes });
      const created = await createAppointment(tx, org.id, {
        locationId: loc.id,
        startsAt,
        durationMin: 60,
        customerId: customer.id,
        propertyId: property.id,
        leadId: lead.id,
        title: `Site consultation — ${label}`.slice(0, 200),
        kind: "consultation",
        createdVia: signedIn ? "portal" : "web",
        depositCents: 0,
        needsBay: false,
        notes: input.notes,
      });
      await tx.update(appointments).set({ address }).where(eq(appointments.id, created.id));
      return { appt: created, customerId: customer.id };
    });
    kickJobs();
    const booking = await issueToken(db, { orgId: org.id, scope: "booking", entityId: appt.id, customerId });
    redirect(`/book/confirmed?b=${booking}`);
  });
}

/** Restarts deposit checkout for a held appointment (e.g. the customer closed the payment page). */
export async function payPendingDeposit(form: FormData) {
  const token = String(form.get("token") ?? "");
  const db = await getDb();
  const ctx = await estimateBookingContext(db, token);
  if (ctx.kind !== "ok" || !ctx.deposit || ctx.depositDueCents <= 0) redirect(`/book?estimate=${encodeURIComponent(token)}`);
  const returnToken = await issueToken(db, { orgId: ctx.orgId, scope: "invoice", entityId: ctx.deposit.id, customerId: ctx.customer.id });
  const checkout = await startCheckout(db, ctx.orgId, ctx.deposit.id, { returnToken });
  redirect(checkoutUrl(checkout, returnToken));
}

export async function openBookingFromEstimate(form: FormData) {
  const token = String(form.get("token") ?? "");
  const db = await getDb();
  const ctx = await estimateBookingContext(db, token);
  if (ctx.kind !== "ok" || !ctx.existing) redirect(`/book?estimate=${encodeURIComponent(token)}`);
  const booking = await issueToken(db, { orgId: ctx.orgId, scope: "booking", entityId: ctx.existing.id, customerId: ctx.customer.id });
  redirect(`/b/${booking}`);
}
