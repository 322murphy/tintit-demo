"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { invoices, users } from "@/lib/db/schema";
import { clientIp, createSession, destroySession, getCtx, type Ctx } from "@/lib/auth/session";
import { issueToken } from "@/lib/auth/tokens";
import { rateLimit } from "@/lib/rate-limit";
import { runAction, zf, type ActionState } from "@/lib/action";
import { AppError, badRequest } from "@/lib/errors";
import { audit, getPublicOrg } from "@/lib/services/core";
import { addFleetVehicle, createFleetRequests, importFleetVehicles, partnerBillTo, type PartnerScope } from "@/lib/services/partner";
import { COVERAGE_KEYS, type CoverageKey } from "@/lib/catalog/coverage";
import { kickJobs } from "@/lib/jobs-runner";

type PartnerCtx = Ctx & { fleetAccountId: string };

async function partnerCtx(): Promise<{ ctx: PartnerCtx; scope: PartnerScope }> {
  const ctx = await getCtx();
  if (!ctx || ctx.kind !== "partner" || !ctx.fleetAccountId) throw new AppError("Your session has expired. Please sign in again.", "unauthorized");
  return { ctx: ctx as PartnerCtx, scope: { orgId: ctx.orgId, fleetAccountId: ctx.fleetAccountId } };
}

const DUMMY_HASH = "$2b$10$CwTycUXWue0Thq9StjUM0uJ8.yYV1u3mM2W2rS0d1Q8k5mYwZ1Z2a";

export async function partnerLogin(_prev: ActionState, form: FormData): Promise<ActionState> {
  const parsed = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(200) }).safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { ok: false, error: "Enter your email and password.", at: Date.now() };
  const ip = await clientIp();
  const rl = rateLimit(`partner-login:${ip}:${parsed.data.email}`, 8, 15 * 60);
  if (!rl.ok) return { ok: false, error: `Too many attempts. Try again in ${Math.ceil((rl.retryAfterSec ?? 60) / 60)} minutes.`, at: Date.now() };
  const db = await getDb();
  const org = await getPublicOrg(db);
  const [user] = await db.select().from(users).where(and(eq(users.orgId, org.id), eq(users.email, parsed.data.email), eq(users.kind, "partner"))).limit(1);
  const ok = await bcrypt.compare(parsed.data.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok || !user.isActive || !user.fleetAccountId) {
    if (user) await audit(db, { orgId: org.id, userId: user.id, action: "auth.partner_login_failed", entityType: "user", entityId: user.id, summary: "Failed partner sign-in", ip });
    return { ok: false, error: "That email and password don't match an active partner account.", at: Date.now() };
  }
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await audit(db, { orgId: org.id, userId: user.id, action: "auth.partner_login", entityType: "user", entityId: user.id, summary: "Partner signed in", ip });
  await createSession({ id: user.id, orgId: user.orgId, kind: "partner", sessionVersion: user.sessionVersion });
  redirect("/partner");
}

export async function partnerLogout() {
  await destroySession();
  redirect("/partner/login");
}

const vehicleSchema = z.object({
  year: zf.optInt(),
  make: zf.req("Make", 60),
  model: zf.req("Model", 80),
  vin: zf.optStr(17),
  unitNumber: zf.optStr(30),
  color: zf.optStr(40),
  vehicleClassId: zf.optUuid(),
});

export async function addPartnerVehicle(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(vehicleSchema, form, async (v) => {
    const { ctx, scope } = await partnerCtx();
    const vin = v.vin?.toUpperCase() ?? null;
    if (vin && !/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) throw badRequest("A VIN is 17 letters and numbers (no I, O or Q).", { vin: "Invalid VIN" });
    if (v.year !== null && (v.year < 1950 || v.year > new Date().getFullYear() + 1)) throw badRequest("Enter a valid year.", { year: "Invalid year" });
    const db = await getDb();
    const billTo = await partnerBillTo(db, scope, ctx.customerId);
    await addFleetVehicle(db, scope, billTo.id, { year: v.year, make: v.make, model: v.model, vin, unitNumber: v.unitNumber, color: v.color, vehicleClassId: v.vehicleClassId });
    revalidatePath("/partner/vehicles");
    return { message: "Vehicle added." };
  });
}

export async function importPartnerVehicles(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await getCtx();
  if (!ctx || ctx.kind !== "partner" || !ctx.fleetAccountId) return { ok: false, error: "Your session has expired. Please sign in again.", at: Date.now() };
  const scope: PartnerScope = { orgId: ctx.orgId, fleetAccountId: ctx.fleetAccountId };
  const file = form.get("file");
  const pasted = String(form.get("csv") ?? "");
  let text = pasted;
  if (file instanceof File && file.size > 0) {
    if (file.size > 1024 * 1024) return { ok: false, error: "CSV files must be 1 MB or smaller.", at: Date.now() };
    text = await file.text();
  }
  if (!text.trim()) return { ok: false, error: "Choose a CSV file or paste rows.", at: Date.now() };
  try {
    const db = await getDb();
    const billTo = await partnerBillTo(db, scope, ctx.customerId);
    const res = await importFleetVehicles(db, scope, billTo.id, text);
    revalidatePath("/partner/vehicles");
    return { ok: res.inserted > 0, message: `${res.inserted} of ${res.total} vehicle${res.total === 1 ? "" : "s"} added.`, error: res.inserted ? undefined : "No rows were imported.", data: { errors: res.errors, inserted: res.inserted, total: res.total }, at: Date.now() };
  } catch (err) {
    return { ok: false, error: err instanceof AppError ? err.message : "We couldn't read that file.", at: Date.now() };
  }
}

const requestSchema = z.object({
  vehicleIds: z.array(z.string().uuid()).min(1, "Select at least one vehicle").max(50),
  coverage: z.array(z.enum(COVERAGE_KEYS as [CoverageKey, ...CoverageKey[]])).min(1, "Choose at least one window"),
  filmId: zf.uuid(),
  vlt: zf.optInt(),
  poNumber: zf.optStr(60),
  preferredDates: zf.optStr(300),
  notes: zf.optStr(1000),
});

export async function submitPartnerRequest(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(requestSchema, form, async (input) => {
    const { ctx, scope } = await partnerCtx();
    if (!rateLimit(`partner-request:${ctx.userId}`, 10, 10 * 60).ok) throw new AppError("Too many requests. Please wait a few minutes.", "rate_limited");
    const vehicles = input.vehicleIds.map((id) => {
      const cls = String(form.get(`class_${id}`) ?? "");
      return { vehicleId: id, vehicleClassId: /^[0-9a-f-]{36}$/i.test(cls) ? cls : null };
    });
    const db = await getDb();
    const results = await createFleetRequests(
      db,
      scope,
      { userId: ctx.userId, name: ctx.name, email: ctx.email, customerId: ctx.customerId, ip: await clientIp(), userAgent: (await headers()).get("user-agent") },
      { vehicles, coverage: input.coverage, filmId: input.filmId, vlt: input.vlt, poNumber: input.poNumber, preferredDates: input.preferredDates, notes: input.notes },
    );
    kickJobs();
    revalidatePath("/partner");
    revalidatePath("/partner/jobs");
    const ok = results.filter((r) => r.status === "submitted").length;
    return { message: `${ok} of ${results.length} request${results.length === 1 ? "" : "s"} submitted.`, data: { results } };
  });
}

/** Opens an account invoice via a fresh guest token after an account-ownership check. */
export async function openPartnerInvoice(form: FormData) {
  const ctx = await getCtx();
  if (!ctx || ctx.kind !== "partner" || !ctx.fleetAccountId) redirect("/partner/login");
  const id = z.string().uuid().safeParse(form.get("id"));
  if (!id.success) redirect("/partner/invoices");
  const db = await getDb();
  const [inv] = await db.select().from(invoices).where(and(eq(invoices.id, id.data), eq(invoices.orgId, ctx.orgId), eq(invoices.fleetAccountId, ctx.fleetAccountId))).limit(1);
  if (!inv) redirect("/partner/invoices");
  const token = await issueToken(db, { orgId: ctx.orgId, scope: "invoice", entityId: inv.id, customerId: inv.customerId, userId: ctx.userId });
  redirect(`/i/${token}`);
}
