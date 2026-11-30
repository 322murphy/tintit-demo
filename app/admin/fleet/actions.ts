"use server";

import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, type DbOrTx } from "@/lib/db";
import { customers, fleetAccounts, fleetPriceOverrides, users, vehicleClasses, vehicles } from "@/lib/db/schema";
import { staffAction, canAccessLocation, type Ctx } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { audit, logActivity } from "@/lib/services/core";
import { findDuplicate } from "@/lib/services/customers";
import { createConsolidatedInvoice } from "@/lib/services/billing";
import { COVERAGE_KEYS, type CoverageKey } from "@/lib/catalog/coverage";
import { badRequest, conflict, forbidden, notFound, pgErrorCode } from "@/lib/errors";
import { customerName, normalizePhone, randomCode, vehicleLabel } from "@/lib/utils";
import { formatCents } from "@/lib/money";

async function loadAccount(db: DbOrTx, ctx: Ctx, id: string) {
  const [a] = await db.select().from(fleetAccounts).where(and(eq(fleetAccounts.id, id), eq(fleetAccounts.orgId, ctx.orgId))).limit(1);
  if (!a) throw notFound("Fleet account");
  if (!canAccessLocation(ctx, a.locationId)) throw forbidden();
  return a;
}

const percentToBps = z
  .string()
  .trim()
  .regex(/^\d{0,2}(\.\d{1,2})?$/, "Enter a percent between 0 and 99.99")
  .transform((v) => Math.round(Number(v || "0") * 100));

const accountSchema = z.object({
  id: zf.optUuid(),
  name: zf.req("Account name", 160),
  type: z.enum(["dealership", "fleet"]),
  status: z.enum(["active", "on_hold", "closed"]),
  locationId: zf.optUuid(),
  billingEmail: zf.email(),
  phone: zf.optStr(30),
  line1: zf.optStr(200),
  city: zf.optStr(80),
  state: zf.optStr(40),
  postalCode: zf.optStr(20),
  paymentTermsDays: zf.int(0, 180),
  creditLimit: zf.money(),
  discountPercent: percentToBps,
  poRequired: zf.bool(),
  notes: zf.optStr(4000),
});

export async function saveFleetAccount(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(accountSchema, form, async (input) => {
    const ctx = await staffAction(input.id ? "fleet.update" : "fleet.create");
    if (!canAccessLocation(ctx, input.locationId)) throw forbidden();
    if (input.creditLimit < 0) throw badRequest("Credit limit can't be negative.", { creditLimit: "Must be 0 or more" });
    const db = await getDb();
    const values = {
      name: input.name,
      type: input.type,
      status: input.status,
      locationId: input.locationId,
      billingEmail: input.billingEmail,
      phone: input.phone,
      billingAddress: { line1: input.line1 ?? undefined, city: input.city ?? undefined, state: input.state ?? undefined, postalCode: input.postalCode ?? undefined },
      paymentTermsDays: input.paymentTermsDays,
      creditLimitCents: input.creditLimit,
      discountBps: input.discountPercent,
      poRequired: input.poRequired,
      notes: input.notes,
    };
    if (input.id) {
      const before = await loadAccount(db, ctx, input.id);
      await db.update(fleetAccounts).set(values).where(eq(fleetAccounts.id, before.id));
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "fleet.update", entityType: "fleet_account", entityId: before.id, summary: `Fleet account updated: ${input.name}`, before, after: values });
      revalidatePath(`/admin/fleet/${before.id}`);
      revalidatePath("/admin/fleet");
      return { message: "Account saved.", data: { id: before.id } };
    }
    const [created] = await db.insert(fleetAccounts).values({ orgId: ctx.orgId, ...values }).returning();
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "fleet.create", entityType: "fleet_account", entityId: created.id, summary: `Fleet account created: ${input.name}` });
    revalidatePath("/admin/fleet");
    return { message: "Account created.", data: { id: created.id } };
  });
}

const contactSchema = z.object({
  accountId: zf.uuid(),
  mode: z.enum(["existing", "new"]),
  customerId: zf.optUuid(),
  firstName: zf.optStr(80),
  lastName: zf.optStr(80),
  email: zf.email(),
  phone: zf.optStr(30),
});

export async function addFleetContact(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(contactSchema, form, async (input) => {
    const ctx = await staffAction("fleet.update");
    const db = await getDb();
    const acct = await loadAccount(db, ctx, input.accountId);
    let target: typeof customers.$inferSelect | undefined;
    if (input.mode === "existing") {
      if (!input.customerId) throw badRequest("Choose a customer.", { customerId: "Choose a customer" });
      [target] = await db.select().from(customers).where(and(eq(customers.id, input.customerId), eq(customers.orgId, ctx.orgId))).limit(1);
      if (!target || target.deletedAt) throw notFound("Customer");
    } else {
      if (!input.firstName && !input.lastName) throw badRequest("Enter the contact's name.", { firstName: "Name required" });
      if (!input.email && !input.phone) throw badRequest("Enter an email or phone.", { email: "Email or phone required" });
      const dupe = await findDuplicate(db, ctx.orgId, { email: input.email, phone: input.phone });
      if (dupe) target = dupe;
    }
    if (target) {
      if (!canAccessLocation(ctx, target.locationId)) throw forbidden();
      if (target.fleetAccountId === acct.id) throw badRequest(`${customerName(target)} is already a contact on this account.`);
      if (target.fleetAccountId) throw conflict(`${customerName(target)} belongs to another fleet account. Remove them there first.`);
      await db.update(customers).set({ fleetAccountId: acct.id, companyName: target.companyName ?? acct.name, updatedAt: new Date() }).where(eq(customers.id, target.id));
      await logActivity(db, { orgId: ctx.orgId, type: "fleet.contact_added", summary: `Linked to fleet account ${acct.name}`, customerId: target.id, userId: ctx.userId });
      revalidatePath(`/admin/fleet/${acct.id}`);
      return { message: `${customerName(target)} linked to ${acct.name}${input.mode === "new" ? " (matched an existing customer)" : ""}.` };
    }
    const [created] = await db
      .insert(customers)
      .values({ orgId: ctx.orgId, locationId: acct.locationId, type: acct.type, firstName: input.firstName, lastName: input.lastName, companyName: acct.name, email: input.email, phone: input.phone, phoneNormalized: normalizePhone(input.phone), preferredContact: "email", leadSource: "fleet", fleetAccountId: acct.id, referralCode: randomCode(7) })
      .returning();
    await logActivity(db, { orgId: ctx.orgId, type: "customer.created", summary: `Contact created for fleet account ${acct.name}`, customerId: created.id, userId: ctx.userId });
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "fleet.contact_add", entityType: "fleet_account", entityId: acct.id, summary: `Contact ${customerName(created)} added` });
    revalidatePath(`/admin/fleet/${acct.id}`);
    return { message: `${customerName(created)} added.` };
  });
}

export async function removeFleetContact(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ accountId: zf.uuid(), customerId: zf.uuid() }), form, async ({ accountId, customerId }) => {
    const ctx = await staffAction("fleet.update");
    const db = await getDb();
    const acct = await loadAccount(db, ctx, accountId);
    const res = await db.update(customers).set({ fleetAccountId: null, updatedAt: new Date() }).where(and(eq(customers.id, customerId), eq(customers.fleetAccountId, acct.id), eq(customers.orgId, ctx.orgId))).returning();
    if (!res.length) throw notFound("Contact");
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "fleet.contact_remove", entityType: "fleet_account", entityId: acct.id, summary: `Contact ${customerName(res[0])} removed from ${acct.name}` });
    revalidatePath(`/admin/fleet/${acct.id}`);
    return { message: "Contact removed from the account." };
  });
}

const vehicleSchema = z.object({
  accountId: zf.uuid(),
  customerId: zf.optUuid(),
  year: zf.optInt(),
  make: zf.req("Make", 60),
  model: zf.req("Model", 60),
  vehicleClassId: zf.optUuid(),
  color: zf.optStr(40),
  vin: zf.optStr(17),
  plate: zf.optStr(12),
  unitNumber: zf.optStr(30),
});

export async function addFleetVehicle(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(vehicleSchema, form, async (v) => {
    const ctx = await staffAction("fleet.update");
    const db = await getDb();
    const acct = await loadAccount(db, ctx, v.accountId);
    if (v.vin && !/^[A-HJ-NPR-Z0-9]{17}$/i.test(v.vin)) throw badRequest("VIN must be 17 characters (no I, O or Q).", { vin: "Invalid VIN" });
    if (v.customerId) {
      const [c] = await db.select({ f: customers.fleetAccountId }).from(customers).where(and(eq(customers.id, v.customerId), eq(customers.orgId, ctx.orgId))).limit(1);
      if (!c || c.f !== acct.id) throw badRequest("Choose one of this account's contacts.", { customerId: "Not an account contact" });
    }
    if (v.vehicleClassId) {
      const [k] = await db.select({ id: vehicleClasses.id }).from(vehicleClasses).where(and(eq(vehicleClasses.id, v.vehicleClassId), eq(vehicleClasses.orgId, ctx.orgId))).limit(1);
      if (!k) throw badRequest("Unknown vehicle class.");
    }
    if (v.unitNumber) {
      const [dupe] = await db.select({ id: vehicles.id }).from(vehicles).where(and(eq(vehicles.fleetAccountId, acct.id), sql`lower(${vehicles.unitNumber}) = lower(${v.unitNumber})`)).limit(1);
      if (dupe) throw badRequest(`Unit ${v.unitNumber} already exists on this account.`, { unitNumber: "Duplicate unit number" });
    }
    const [created] = await db
      .insert(vehicles)
      .values({ orgId: ctx.orgId, fleetAccountId: acct.id, customerId: v.customerId, year: v.year, make: v.make, model: v.model, vehicleClassId: v.vehicleClassId, color: v.color, vin: v.vin?.toUpperCase() ?? null, plate: v.plate?.toUpperCase() ?? null, unitNumber: v.unitNumber })
      .returning();
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "fleet.vehicle_add", entityType: "fleet_account", entityId: acct.id, summary: `Vehicle added: ${vehicleLabel(created)}${v.unitNumber ? ` (unit ${v.unitNumber})` : ""}` });
    revalidatePath(`/admin/fleet/${acct.id}`);
    revalidatePath("/admin/vehicles");
    return { message: "Vehicle added." };
  });
}

const overrideSchema = z.object({
  accountId: zf.uuid(),
  vehicleClassId: z.string().uuid("Choose a vehicle class"),
  coverageKey: z.enum(COVERAGE_KEYS as [CoverageKey, ...CoverageKey[]], { errorMap: () => ({ message: "Choose a coverage" }) }),
  price: zf.money(),
});

export async function savePriceOverride(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(overrideSchema, form, async (input) => {
    const ctx = await staffAction("fleet.update");
    if (input.price <= 0) throw badRequest("Enter a price greater than $0.", { price: "Must be greater than 0" });
    const db = await getDb();
    const acct = await loadAccount(db, ctx, input.accountId);
    const [cls] = await db.select().from(vehicleClasses).where(and(eq(vehicleClasses.id, input.vehicleClassId), eq(vehicleClasses.orgId, ctx.orgId))).limit(1);
    if (!cls) throw badRequest("Unknown vehicle class.", { vehicleClassId: "Unknown class" });
    const [existing] = await db.select().from(fleetPriceOverrides).where(and(eq(fleetPriceOverrides.fleetAccountId, acct.id), eq(fleetPriceOverrides.vehicleClassId, cls.id), eq(fleetPriceOverrides.coverageKey, input.coverageKey))).limit(1);
    if (existing) await db.update(fleetPriceOverrides).set({ priceCents: input.price }).where(eq(fleetPriceOverrides.id, existing.id));
    else await db.insert(fleetPriceOverrides).values({ orgId: ctx.orgId, fleetAccountId: acct.id, vehicleClassId: cls.id, coverageKey: input.coverageKey, priceCents: input.price });
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "fleet.price_override", entityType: "fleet_account", entityId: acct.id, summary: `${cls.name} ${input.coverageKey} set to ${formatCents(input.price)} for ${acct.name}`, before: existing ?? null, after: { priceCents: input.price } });
    revalidatePath(`/admin/fleet/${acct.id}`);
    return { message: existing ? "Override updated." : "Override added." };
  });
}

export async function deletePriceOverride(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ accountId: zf.uuid(), id: zf.uuid() }), form, async ({ accountId, id }) => {
    const ctx = await staffAction("fleet.update");
    const db = await getDb();
    const acct = await loadAccount(db, ctx, accountId);
    const res = await db.delete(fleetPriceOverrides).where(and(eq(fleetPriceOverrides.id, id), eq(fleetPriceOverrides.fleetAccountId, acct.id), eq(fleetPriceOverrides.orgId, ctx.orgId))).returning();
    if (!res.length) throw notFound("Override");
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "fleet.price_override_delete", entityType: "fleet_account", entityId: acct.id, summary: `Price override removed (${res[0].coverageKey})`, before: res[0] });
    revalidatePath(`/admin/fleet/${acct.id}`);
    return { message: "Override removed — retail pricing applies." };
  });
}

export async function createStatement(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ accountId: zf.uuid(), poNumber: zf.optStr(60) }), form, async ({ accountId, poNumber }) => {
    const ctx = await staffAction(["fleet.update", "invoices.create"]);
    const db = await getDb();
    const acct = await loadAccount(db, ctx, accountId);
    if (acct.poRequired && !poNumber) throw badRequest(`${acct.name} requires a PO number on every invoice.`, { poNumber: "PO number required" });
    const inv = await db.transaction(async (tx) => {
      const created = await createConsolidatedInvoice(tx, { orgId: ctx.orgId, userId: ctx.userId }, acct.id, poNumber);
      await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: "fleet.consolidated_invoice", entityType: "invoice", entityId: created.id, summary: `Consolidated invoice ${created.number} for ${acct.name} (${formatCents(created.totalCents)})` });
      return created;
    });
    revalidatePath(`/admin/fleet/${acct.id}`);
    revalidatePath("/admin/invoices");
    return { message: `Invoice ${inv.number} created for ${formatCents(inv.totalCents)}.`, data: { invoiceId: inv.id, number: inv.number } };
  });
}

function tempPassword() {
  const a = randomCode(4);
  const b = randomCode(4);
  const c = randomCode(4);
  return `${a}-${b}-${c}`;
}

export async function createPartnerUser(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ accountId: zf.uuid(), name: zf.req("Name", 120), email: z.string().trim().toLowerCase().email("Enter a valid email"), customerId: zf.optUuid() }), form, async (input) => {
    const ctx = await staffAction("fleet.update");
    const db = await getDb();
    const acct = await loadAccount(db, ctx, input.accountId);
    if (acct.status === "closed") throw conflict("This account is closed.");
    if (input.customerId) {
      const [c] = await db.select({ f: customers.fleetAccountId }).from(customers).where(and(eq(customers.id, input.customerId), eq(customers.orgId, ctx.orgId))).limit(1);
      if (!c || c.f !== acct.id) throw badRequest("Choose one of this account's contacts.", { customerId: "Not an account contact" });
    }
    const password = tempPassword();
    const passwordHash = await bcrypt.hash(password, 10);
    try {
      const [u] = await db.insert(users).values({ orgId: ctx.orgId, kind: "partner", email: input.email, name: input.name, roleKey: "partner", passwordHash, fleetAccountId: acct.id, customerId: input.customerId }).returning({ id: users.id });
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "fleet.partner_user_create", entityType: "user", entityId: u.id, summary: `Partner portal user ${input.email} created for ${acct.name}` });
    } catch (err) {
      if (pgErrorCode(err) === "23505") throw badRequest("A partner user with that email already exists.", { email: "Already in use" });
      throw err;
    }
    revalidatePath(`/admin/fleet/${acct.id}`);
    return { message: `Portal access created for ${input.email}.`, data: { email: input.email, password } };
  });
}

export async function setPartnerUserActive(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ accountId: zf.uuid(), userId: zf.uuid(), active: zf.bool() }), form, async ({ accountId, userId, active }) => {
    const ctx = await staffAction("fleet.update");
    const db = await getDb();
    const acct = await loadAccount(db, ctx, accountId);
    const res = await db
      .update(users)
      .set({ isActive: active, sessionVersion: sql`${users.sessionVersion} + 1` })
      .where(and(eq(users.id, userId), eq(users.orgId, ctx.orgId), eq(users.kind, "partner"), eq(users.fleetAccountId, acct.id)))
      .returning({ email: users.email });
    if (!res.length) throw notFound("Portal user");
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: active ? "fleet.partner_user_reactivate" : "fleet.partner_user_deactivate", entityType: "user", entityId: userId, summary: `Partner portal user ${res[0].email} ${active ? "reactivated" : "deactivated"}` });
    revalidatePath(`/admin/fleet/${acct.id}`);
    return { message: active ? "Access restored." : "Access revoked and sessions signed out." };
  });
}

export async function resetPartnerPassword(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ accountId: zf.uuid(), userId: zf.uuid() }), form, async ({ accountId, userId }) => {
    const ctx = await staffAction("fleet.update");
    const db = await getDb();
    const acct = await loadAccount(db, ctx, accountId);
    const password = tempPassword();
    const res = await db
      .update(users)
      .set({ passwordHash: await bcrypt.hash(password, 10), sessionVersion: sql`${users.sessionVersion} + 1` })
      .where(and(eq(users.id, userId), eq(users.orgId, ctx.orgId), eq(users.kind, "partner"), eq(users.fleetAccountId, acct.id)))
      .returning({ email: users.email });
    if (!res.length) throw notFound("Portal user");
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "fleet.partner_password_reset", entityType: "user", entityId: userId, summary: `Temporary password issued for ${res[0].email}` });
    return { message: `New temporary password for ${res[0].email}.`, data: { email: res[0].email, password } };
  });
}
