"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { appointments, customers, estimates, feedback, invoices, jobs, properties, users, vehicles, warranties } from "@/lib/db/schema";
import { clientIp, destroySession, getCtx, type Ctx } from "@/lib/auth/session";
import { issueToken } from "@/lib/auth/tokens";
import { rateLimit } from "@/lib/rate-limit";
import { runAction, zf, type ActionState } from "@/lib/action";
import { AppError, badRequest, notFound } from "@/lib/errors";
import { logActivity, notify } from "@/lib/services/core";
import { recordInbound, setConsent } from "@/lib/services/messaging";
import { resolveVehicleClass } from "@/lib/services/catalog";
import { emitEvent } from "@/lib/services/automation";
import { submitClaim } from "@/lib/services/warranty";
import { saveUpload } from "@/lib/services/files";
import { getSetting } from "@/lib/settings";
import { normalizePhone, randomCode } from "@/lib/utils";
import { kickJobs } from "@/lib/jobs-runner";

type CustomerCtx = Ctx & { customerId: string };

async function customerCtx(): Promise<CustomerCtx> {
  const ctx = await getCtx();
  if (!ctx || ctx.kind !== "customer" || !ctx.customerId) throw new AppError("Your session has expired. Please sign in again.", "unauthorized");
  return ctx as CustomerCtx;
}

export async function portalLogout() {
  await destroySession();
  redirect("/portal/login");
}

const DOC_SCOPES = { estimate: "/e/", invoice: "/i/", booking: "/b/", warranty: "/w/" } as const;

/** Opens a guest document after an ownership check, using a freshly issued scoped token. */
export async function openDocument(form: FormData) {
  const ctx = await getCtx();
  if (!ctx || ctx.kind !== "customer" || !ctx.customerId) redirect("/portal/login");
  const kind = String(form.get("kind")) as keyof typeof DOC_SCOPES;
  const id = z.string().uuid().safeParse(form.get("id"));
  if (!(kind in DOC_SCOPES) || !id.success) redirect("/portal");
  const db = await getDb();
  const owned = async () => {
    const where = (table: typeof estimates | typeof invoices | typeof appointments | typeof warranties) => and(eq(table.id, id.data), eq(table.orgId, ctx.orgId), eq(table.customerId, ctx.customerId!));
    if (kind === "estimate") return (await db.select({ id: estimates.id }).from(estimates).where(where(estimates)).limit(1)).length > 0;
    if (kind === "invoice") return (await db.select({ id: invoices.id }).from(invoices).where(where(invoices)).limit(1)).length > 0;
    if (kind === "booking") return (await db.select({ id: appointments.id }).from(appointments).where(where(appointments)).limit(1)).length > 0;
    return (await db.select({ id: warranties.id }).from(warranties).where(where(warranties)).limit(1)).length > 0;
  };
  if (!(await owned())) redirect("/portal");
  const token = await issueToken(db, { orgId: ctx.orgId, scope: kind, entityId: id.data, customerId: ctx.customerId, userId: ctx.userId });
  redirect(`${DOC_SCOPES[kind]}${token}`);
}

export async function saveProfile(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ firstName: zf.req("First name", 80), lastName: zf.req("Last name", 80), phone: zf.optStr(30) }), form, async (input) => {
    const ctx = await customerCtx();
    if (input.phone && input.phone.replace(/\D/g, "").length < 10) throw badRequest("Enter a 10-digit mobile number.", { phone: "Enter a 10-digit mobile number" });
    const db = await getDb();
    await db.transaction(async (tx) => {
      await tx.update(customers).set({ firstName: input.firstName, lastName: input.lastName, phone: input.phone, phoneNormalized: normalizePhone(input.phone), updatedAt: new Date() }).where(and(eq(customers.id, ctx.customerId), eq(customers.orgId, ctx.orgId)));
      await tx.update(users).set({ name: `${input.firstName} ${input.lastName}` }).where(eq(users.id, ctx.userId));
      await logActivity(tx, { orgId: ctx.orgId, type: "customer.updated", summary: "Customer updated their profile in the portal", customerId: ctx.customerId });
    });
    revalidatePath("/portal", "layout");
    return { message: "Profile saved." };
  });
}

export async function savePreferences(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ marketingEmail: zf.bool(), marketingSms: zf.bool(), serviceSms: zf.bool() }), form, async (input) => {
    const ctx = await customerCtx();
    const db = await getDb();
    const ip = await clientIp();
    const [c] = await db.select().from(customers).where(and(eq(customers.id, ctx.customerId), eq(customers.orgId, ctx.orgId))).limit(1);
    if (!c) throw notFound("Customer");
    await db.transaction(async (tx) => {
      const base = { orgId: ctx.orgId, customerId: c.id, source: "portal", ip };
      if (c.marketingEmailOptIn !== input.marketingEmail) await setConsent(tx, { ...base, channel: "email", purpose: "marketing", granted: input.marketingEmail });
      if (c.marketingSmsOptIn !== input.marketingSms && input.serviceSms) await setConsent(tx, { ...base, channel: "sms", purpose: "marketing", granted: input.marketingSms });
      if (c.smsOptedOut === input.serviceSms) await setConsent(tx, { ...base, channel: "sms", purpose: "transactional", granted: input.serviceSms });
    });
    revalidatePath("/portal/profile");
    return { message: "Communication preferences saved." };
  });
}

export async function addPortalVehicle(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({ year: zf.optInt(), make: zf.req("Make", 60), model: zf.req("Model", 80), color: zf.optStr(40), plate: zf.optStr(12), vin: zf.optStr(17) }),
    form,
    async (v) => {
      const ctx = await customerCtx();
      if (v.vin && !/^[A-HJ-NPR-Z0-9]{17}$/i.test(v.vin)) throw badRequest("A VIN is 17 letters and numbers (no I, O or Q).", { vin: "Invalid VIN" });
      if (v.year !== null && (v.year < 1950 || v.year > new Date().getFullYear() + 1)) throw badRequest("Enter a valid year.", { year: "Invalid year" });
      const db = await getDb();
      const vehicleClassId = await resolveVehicleClass(db, ctx.orgId, v.make, v.model, null);
      await db.insert(vehicles).values({ orgId: ctx.orgId, customerId: ctx.customerId, year: v.year, make: v.make, model: v.model, color: v.color, plate: v.plate?.toUpperCase() ?? null, vin: v.vin?.toUpperCase() ?? null, vehicleClassId });
      await logActivity(db, { orgId: ctx.orgId, type: "vehicle.added", summary: `Vehicle added in portal: ${[v.year, v.make, v.model].filter(Boolean).join(" ")}`, customerId: ctx.customerId });
      revalidatePath("/portal/vehicles");
      return { message: "Vehicle added." };
    },
  );
}

export async function addPortalProperty(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({ name: zf.req("Name", 120), kind: z.enum(["residential", "commercial"]), line1: zf.req("Street address", 200), city: zf.optStr(80), state: zf.optStr(40), postalCode: zf.optStr(20) }),
    form,
    async (p) => {
      const ctx = await customerCtx();
      const db = await getDb();
      await db.insert(properties).values({ orgId: ctx.orgId, customerId: ctx.customerId, name: p.name, kind: p.kind, addressLine1: p.line1, city: p.city, state: p.state, postalCode: p.postalCode });
      revalidatePath("/portal/properties");
      return { message: "Property added." };
    },
  );
}

export async function sendPortalMessage(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ body: zf.req("Message", 2000) }), form, async ({ body }) => {
    const ctx = await customerCtx();
    if (!rateLimit(`portal-msg:${ctx.userId}`, 10, 10 * 60).ok) throw new AppError("You're sending messages quickly — please wait a few minutes.", "rate_limited");
    const db = await getDb();
    await db.transaction(async (tx) => {
      await recordInbound(tx, { orgId: ctx.orgId, customerId: ctx.customerId, channel: "portal", from: ctx.email, body });
      await notify(tx, { orgId: ctx.orgId, title: `Portal message from ${ctx.name}`, body: body.slice(0, 200), link: "/admin/inbox", roleKeys: ["manager", "sales"] });
    });
    revalidatePath("/portal/messages");
    return { message: "Sent." };
  });
}

export async function submitFeedback(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ rating: z.coerce.number({ invalid_type_error: "Choose a rating" }).int().min(1, "Choose a rating").max(5), comment: zf.optStr(2000), jobId: zf.optUuid() }), form, async (input) => {
    const ctx = await customerCtx();
    const db = await getDb();
    if (input.jobId) {
      const [j] = await db.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.id, input.jobId), eq(jobs.customerId, ctx.customerId), eq(jobs.orgId, ctx.orgId))).limit(1);
      if (!j) throw notFound("Job");
    }
    const complaint = input.rating <= 2;
    await db.transaction(async (tx) => {
      const [fb] = await tx.insert(feedback).values({ orgId: ctx.orgId, customerId: ctx.customerId, jobId: input.jobId, rating: input.rating, comment: input.comment, status: complaint ? "complaint_open" : "new" }).returning();
      if (complaint) await notify(tx, { orgId: ctx.orgId, title: `${input.rating}-star feedback from ${ctx.name}`, body: input.comment?.slice(0, 200) ?? undefined, link: "/admin/reputation", roleKeys: ["owner", "manager"], level: "warning" });
      await emitEvent(tx, { orgId: ctx.orgId, type: "feedback.received", entityType: "feedback", entityId: fb.id, payload: { feedbackId: fb.id, customerId: ctx.customerId, jobId: input.jobId, rating: input.rating } });
    });
    kickJobs();
    const company = await getSetting(db, ctx.orgId, "company");
    revalidatePath("/portal/feedback");
    return { message: "Thank you for your feedback.", data: { reviewUrl: company.googleReviewUrl || null, complaint } };
  });
}

export async function submitWarrantyClaim(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ warrantyId: zf.uuid(), issueType: zf.req("Issue type", 80), description: zf.req("Description", 4000) }), form, async (input) => {
    const ctx = await customerCtx();
    if (!rateLimit(`claim:${ctx.userId}`, 5, 60 * 60).ok) throw new AppError("Too many claims submitted. Please call us.", "rate_limited");
    const photo = form.get("photo");
    const file = photo instanceof File && photo.size > 0 ? photo : null;
    const db = await getDb();
    const claim = await db.transaction(async (tx) => {
      const c = await submitClaim(tx, { orgId: ctx.orgId, warrantyId: input.warrantyId, customerId: ctx.customerId, issueType: input.issueType, description: input.description, userId: ctx.userId });
      if (file) await saveUpload(tx, { orgId: ctx.orgId, userId: ctx.userId, entityType: "warranty_claim", entityId: c.id, file, kind: "photo", visibility: "customer", caption: "Customer photo" });
      await logActivity(tx, { orgId: ctx.orgId, type: "warranty_claim.submitted", summary: `Warranty claim ${c.number} submitted in portal`, customerId: ctx.customerId });
      return c;
    });
    kickJobs();
    redirect(`/portal/warranties/claims/${claim.id}?new=1`);
  });
}

export async function ensureReferralCode() {
  const ctx = await getCtx();
  if (!ctx || ctx.kind !== "customer" || !ctx.customerId) redirect("/portal/login");
  const db = await getDb();
  const [c] = await db.select({ code: customers.referralCode }).from(customers).where(and(eq(customers.id, ctx.customerId), eq(customers.orgId, ctx.orgId))).limit(1);
  if (c && !c.code) await db.update(customers).set({ referralCode: randomCode(7) }).where(eq(customers.id, ctx.customerId));
  revalidatePath("/portal/referrals");
}
