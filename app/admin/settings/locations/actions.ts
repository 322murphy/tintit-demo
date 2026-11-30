"use server";

import { revalidatePath } from "next/cache";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { closures, installationBays, locations, type WeeklyHours } from "@/lib/db/schema";
import { canAccessLocation, staffAction, type Ctx } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { audit } from "@/lib/services/core";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { slugify } from "@/lib/utils";
import { completeStepFromForm, csvList, zPct } from "@/lib/services/settings-admin";

const DAYS = ["0", "1", "2", "3", "4", "5", "6"] as const;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function refresh(id?: string) {
  revalidatePath("/admin/settings/locations");
  if (id) revalidatePath(`/admin/settings/locations/${id}`);
  revalidatePath("/admin/onboarding", "layout");
}

async function loadLocation(ctx: Ctx, id: string) {
  if (!canAccessLocation(ctx, id)) throw forbidden();
  const db = await getDb();
  const [loc] = await db.select().from(locations).where(and(eq(locations.id, id), eq(locations.orgId, ctx.orgId))).limit(1);
  if (!loc) throw notFound("Location");
  return { db, loc };
}

function parseHours(form: FormData): { hours: WeeklyHours; errors: Record<string, string> } {
  const hours: WeeklyHours = {};
  const errors: Record<string, string> = {};
  for (const d of DAYS) {
    const open = String(form.get(`open_${d}`) ?? "");
    const close = String(form.get(`close_${d}`) ?? "");
    const closed = form.get(`closed_${d}`) === "on";
    if (closed) {
      hours[d] = null;
      continue;
    }
    if (!TIME.test(open) || !TIME.test(close)) {
      errors[`open_${d}`] = "Enter open and close times";
      continue;
    }
    if (close <= open) {
      errors[`open_${d}`] = "Close must be after open";
      continue;
    }
    hours[d] = { open, close };
  }
  return { hours, errors };
}

const locationSchema = z.object({
  id: zf.optUuid(),
  name: zf.req("Name", 120),
  slug: z.string().trim().max(80).default(""),
  addressLine1: zf.optStr(200),
  addressLine2: zf.optStr(200),
  city: zf.optStr(80),
  state: zf.optStr(40),
  postalCode: zf.optStr(20),
  phone: zf.optStr(30),
  email: zf.email(),
  timezone: zf.req("Time zone", 64),
  description: zf.optStr(2000),
  isActive: zf.bool(),
});

export async function saveLocation(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(locationSchema, form, async (i) => {
    const ctx = await staffAction("settings.update");
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: i.timezone });
    } catch {
      throw badRequest("Unknown time zone.", { timezone: "Choose a valid IANA time zone" });
    }
    const { hours, errors } = parseHours(form);
    if (Object.keys(errors).length) throw badRequest("Fix the weekly hours.", errors);
    const slug = slugify(i.slug || i.name);
    if (!slug) throw badRequest("Enter a URL slug.", { slug: "Required" });
    const db = await getDb();
    const [dupe] = await db.select({ id: locations.id }).from(locations).where(and(eq(locations.orgId, ctx.orgId), eq(locations.slug, slug), i.id ? ne(locations.id, i.id) : undefined)).limit(1);
    if (dupe) throw badRequest("Another location already uses that slug.", { slug: "Already in use" });
    const values = { name: i.name, slug, addressLine1: i.addressLine1, addressLine2: i.addressLine2, city: i.city, state: i.state, postalCode: i.postalCode, phone: i.phone, email: i.email, timezone: i.timezone, description: i.description, isActive: i.isActive, hours, updatedAt: new Date() };
    if (i.id) {
      const { loc: before } = await loadLocation(ctx, i.id);
      if (!i.isActive && before.isActive) {
        const active = await db.select({ id: locations.id }).from(locations).where(and(eq(locations.orgId, ctx.orgId), eq(locations.isActive, true)));
        if (active.length <= 1) throw badRequest("At least one location must stay active.", { isActive: "Last active location" });
      }
      await db.update(locations).set(values).where(eq(locations.id, i.id));
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "location.update", entityType: "location", entityId: i.id, summary: `Location “${i.name}” updated`, before, after: values });
      await completeStepFromForm(db, ctx, form);
      refresh(i.id);
      return { message: "Location saved.", data: { id: i.id } };
    }
    const [created] = await db.insert(locations).values({ orgId: ctx.orgId, ...values }).returning();
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "location.create", entityType: "location", entityId: created.id, summary: `Location “${i.name}” created`, after: values });
    await completeStepFromForm(db, ctx, form);
    refresh();
    return { message: "Location created.", data: { id: created.id } };
  });
}

export async function saveLocationTax(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid(), taxRate: zPct(25), taxLabor: zf.bool() }), form, async (i) => {
    const ctx = await staffAction("settings.update");
    const { db, loc } = await loadLocation(ctx, i.id);
    const patch = { taxRateBps: i.taxRate, taxLabor: i.taxLabor, updatedAt: new Date() };
    await db.update(locations).set(patch).where(eq(locations.id, i.id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "location.tax", entityType: "location", entityId: i.id, summary: `Tax for ${loc.name}: ${i.taxRate / 100}%${i.taxLabor ? " incl. labor" : " (materials only)"}`, before: { taxRateBps: loc.taxRateBps, taxLabor: loc.taxLabor }, after: patch });
    await completeStepFromForm(db, ctx, form);
    refresh(i.id);
    return { message: "Tax settings saved. New estimates and invoices use this rate." };
  });
}

const rulesSchema = z.object({
  id: zf.uuid(),
  slotIntervalMin: zf.int(5, 240),
  bufferMin: zf.int(0, 240),
  leadTimeHours: zf.int(0, 24 * 14),
  maxDaysAhead: zf.int(1, 365),
  holdMinutes: zf.int(5, 120),
  onlineBooking: zf.bool(),
});

export async function saveBookingRules(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(rulesSchema, form, async ({ id, ...rules }) => {
    const ctx = await staffAction("settings.update");
    const { db, loc } = await loadLocation(ctx, id);
    await db.update(locations).set({ bookingRules: rules, updatedAt: new Date() }).where(eq(locations.id, id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "location.booking_rules", entityType: "location", entityId: id, summary: `Booking rules updated for ${loc.name}`, before: loc.bookingRules, after: rules });
    await completeStepFromForm(db, ctx, form);
    refresh(id);
    revalidatePath("/admin/settings/booking");
    return { message: "Booking rules saved." };
  });
}

const baySchema = z.object({
  id: zf.optUuid(),
  locationId: zf.uuid(),
  name: zf.req("Bay name", 60),
  capabilities: z.string().trim().max(300).default(""),
  isActive: zf.bool(),
  position: zf.int(0, 999),
});

export async function saveBay(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(baySchema, form, async (i) => {
    const ctx = await staffAction("settings.update");
    const { db, loc } = await loadLocation(ctx, i.locationId);
    const values = { name: i.name, capabilities: csvList(i.capabilities).map((c) => c.toLowerCase()), isActive: i.isActive, position: i.position };
    if (i.id) {
      const [before] = await db.select().from(installationBays).where(and(eq(installationBays.id, i.id), eq(installationBays.orgId, ctx.orgId))).limit(1);
      if (!before) throw notFound("Bay");
      await db.update(installationBays).set(values).where(eq(installationBays.id, i.id));
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "bay.update", entityType: "installation_bay", entityId: i.id, summary: `Bay “${i.name}” updated (${loc.name})`, before, after: values });
    } else {
      const [created] = await db.insert(installationBays).values({ orgId: ctx.orgId, locationId: loc.id, ...values }).returning();
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "bay.create", entityType: "installation_bay", entityId: created.id, summary: `Bay “${i.name}” added to ${loc.name}`, after: values });
    }
    await completeStepFromForm(db, ctx, form);
    refresh(loc.id);
    return { message: "Bay saved." };
  });
}

const closureSchema = z.object({ scopeLocationId: zf.uuid(), allLocations: zf.bool(), date: zf.date(), reason: zf.req("Reason", 200) });

export async function addClosure(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(closureSchema, form, async (i) => {
    const ctx = await staffAction("settings.update");
    const { db, loc } = await loadLocation(ctx, i.scopeLocationId);
    if (i.allLocations && ctx.locationIds !== null) throw forbidden("Only staff with access to every location can add business-wide closures.");
    const locationId = i.allLocations ? null : loc.id;
    const [created] = await db.insert(closures).values({ orgId: ctx.orgId, locationId, date: i.date, reason: i.reason }).returning();
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "closure.create", entityType: "closure", entityId: created.id, summary: `Closure on ${i.date} (${locationId ? loc.name : "all locations"}): ${i.reason}`, after: created });
    refresh(loc.id);
    return { message: "Closure added. Online booking skips this date." };
  });
}

export async function deleteClosure(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid(), locationId: zf.uuid() }), form, async ({ id, locationId }) => {
    const ctx = await staffAction("settings.update");
    const db = await getDb();
    const [before] = await db.select().from(closures).where(and(eq(closures.id, id), eq(closures.orgId, ctx.orgId))).limit(1);
    if (!before) throw notFound("Closure");
    if (before.locationId && !canAccessLocation(ctx, before.locationId)) throw forbidden();
    await db.delete(closures).where(eq(closures.id, id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "closure.delete", entityType: "closure", entityId: id, summary: `Removed closure on ${before.date}`, before });
    refresh(locationId);
    return { message: "Closure removed." };
  });
}
