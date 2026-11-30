"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq, ilike, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { customers, dataJobs, savedViews, users, vehicles } from "@/lib/db/schema";
import { staffAction, canAccessLocation } from "@/lib/auth/session";
import { hasAnyPermission } from "@/lib/auth/permissions";
import { runAction, zf, type ActionState } from "@/lib/action";
import { audit, logActivity } from "@/lib/services/core";
import { findDuplicate, mergeCustomers } from "@/lib/services/customers";
import { setConsent } from "@/lib/services/messaging";
import { saveUpload } from "@/lib/services/files";
import { customerName, normalizePhone, parseCsv, randomCode } from "@/lib/utils";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { resolveVehicleClass } from "@/lib/services/catalog";
import { bodyClassToVehicleClass } from "@/lib/integrations/vehicle-data";
import { CUSTOMER_TYPES } from "@/lib/catalog/labels";
import { IMPORT_FIELDS, type CustomerOption } from "@/components/crm/types";

const CUSTOMER_TYPE_VALUES = ["individual", "residential", "commercial", "dealership", "fleet", "property_manager", "contractor", "referral_partner"] as const;

const customerSchema = z.object({
  id: zf.optUuid(),
  type: z.enum(CUSTOMER_TYPE_VALUES),
  firstName: zf.optStr(80),
  lastName: zf.optStr(80),
  companyName: zf.optStr(120),
  email: zf.email(),
  phone: zf.optStr(30),
  preferredContact: z.enum(["email", "sms", "phone"]),
  leadSource: zf.optStr(60),
  locationId: zf.optUuid(),
  assignedTo: zf.optUuid(),
  tags: zf.optStr(300),
  notes: zf.optStr(4000),
  line1: zf.optStr(200),
  city: zf.optStr(80),
  state: zf.optStr(40),
  postalCode: zf.optStr(20),
  allowDuplicate: zf.bool(),
});

export async function saveCustomer(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(customerSchema, form, async (input) => {
    const ctx = await staffAction(input.id ? "customers.update" : "customers.create");
    if (!input.firstName && !input.lastName && !input.companyName) throw badRequest("Enter a name or company.", { firstName: "Name or company required" });
    if (!canAccessLocation(ctx, input.locationId)) throw forbidden();
    const db = await getDb();
    if (!input.allowDuplicate) {
      const dupe = await findDuplicate(db, ctx.orgId, { email: input.email, phone: input.phone }, input.id ?? undefined);
      if (dupe) return { ok: false, error: `Possible duplicate of ${[dupe.firstName, dupe.lastName].filter(Boolean).join(" ") || dupe.companyName}. Tick “Save anyway” or open the existing record.`, data: { duplicateId: dupe.id } };
    }
    const values = {
      type: input.type,
      firstName: input.firstName,
      lastName: input.lastName,
      companyName: input.companyName,
      email: input.email,
      phone: input.phone,
      phoneNormalized: normalizePhone(input.phone),
      preferredContact: input.preferredContact,
      leadSource: input.leadSource,
      locationId: input.locationId,
      assignedTo: input.assignedTo,
      tags: (input.tags ?? "").split(",").map((t) => t.trim()).filter(Boolean),
      notes: input.notes,
      billingAddress: { line1: input.line1 ?? undefined, city: input.city ?? undefined, state: input.state ?? undefined, postalCode: input.postalCode ?? undefined },
      updatedAt: new Date(),
    };
    if (input.id) {
      const [before] = await db.select().from(customers).where(and(eq(customers.id, input.id), eq(customers.orgId, ctx.orgId))).limit(1);
      if (!before) throw notFound("Customer");
      await db.update(customers).set(values).where(eq(customers.id, input.id));
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "customer.update", entityType: "customer", entityId: input.id, summary: "Customer updated", before, after: values });
      revalidatePath(`/admin/customers/${input.id}`);
      return { message: "Customer saved.", data: { id: input.id } };
    }
    const [created] = await db.insert(customers).values({ orgId: ctx.orgId, ...values, referralCode: randomCode(7) }).returning();
    await logActivity(db, { orgId: ctx.orgId, type: "customer.created", summary: "Customer created by staff", customerId: created.id, userId: ctx.userId });
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "customer.create", entityType: "customer", entityId: created.id, summary: "Customer created" });
    revalidatePath("/admin/customers");
    return { message: "Customer created.", data: { id: created.id } };
  });
}

export async function addCustomerNote(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ customerId: zf.uuid(), body: zf.req("Note", 4000) }), form, async ({ customerId, body }) => {
    const ctx = await staffAction("customers.update");
    const db = await getDb();
    const [c] = await db.select({ id: customers.id }).from(customers).where(and(eq(customers.id, customerId), eq(customers.orgId, ctx.orgId))).limit(1);
    if (!c) throw notFound("Customer");
    await logActivity(db, { orgId: ctx.orgId, type: "note", summary: "Internal note", body, customerId, userId: ctx.userId });
    revalidatePath(`/admin/customers/${customerId}`);
    return { message: "Note added." };
  });
}

const vehicleSchema = z.object({
  customerId: z.string().uuid("Choose the owner"),
  year: zf.optInt(),
  make: zf.req("Make", 60),
  model: zf.req("Model", 60),
  trim: zf.optStr(60),
  bodyStyle: zf.optStr(40),
  vehicleClassId: zf.optUuid(),
  color: zf.optStr(40),
  vin: zf.optStr(17),
  plate: zf.optStr(12),
  unitNumber: zf.optStr(30),
  existingTint: zf.optStr(200),
  notes: zf.optStr(1000),
});

export async function addVehicle(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(vehicleSchema, form, async (v) => {
    const ctx = await staffAction("customers.update");
    const db = await getDb();
    const [c] = await db.select().from(customers).where(and(eq(customers.id, v.customerId), eq(customers.orgId, ctx.orgId))).limit(1);
    if (!c) throw notFound("Customer");
    if (!canAccessLocation(ctx, c.locationId)) throw forbidden();
    if (v.vin && !/^[A-HJ-NPR-Z0-9]{17}$/i.test(v.vin)) throw badRequest("VIN must be 17 characters (no I, O or Q).", { vin: "Invalid VIN" });
    const vehicleClassId = v.vehicleClassId ?? (await resolveVehicleClass(db, ctx.orgId, v.make, v.model, bodyClassToVehicleClass(v.bodyStyle)));
    const [created] = await db
      .insert(vehicles)
      .values({ orgId: ctx.orgId, customerId: c.id, fleetAccountId: c.fleetAccountId, year: v.year, make: v.make, model: v.model, trim: v.trim, bodyStyle: v.bodyStyle, vehicleClassId, color: v.color, vin: v.vin?.toUpperCase() ?? null, plate: v.plate?.toUpperCase() ?? null, unitNumber: v.unitNumber, existingTint: v.existingTint, notes: v.notes })
      .returning();
    await logActivity(db, { orgId: ctx.orgId, type: "vehicle.added", summary: `Vehicle added: ${[v.year, v.make, v.model].filter(Boolean).join(" ")}`, customerId: c.id, userId: ctx.userId });
    revalidatePath(`/admin/customers/${c.id}`);
    revalidatePath("/admin/vehicles");
    return { message: "Vehicle added.", data: { id: created.id } };
  });
}

export async function updateConsent(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ customerId: zf.uuid(), marketingEmail: zf.bool(), marketingSms: zf.bool(), smsOptOut: zf.bool() }), form, async (i) => {
    const ctx = await staffAction("customers.update");
    const db = await getDb();
    const [c] = await db.select().from(customers).where(and(eq(customers.id, i.customerId), eq(customers.orgId, ctx.orgId))).limit(1);
    if (!c) throw notFound("Customer");
    const src = `staff:${ctx.userId}`;
    if (c.marketingEmailOptIn !== i.marketingEmail) await setConsent(db, { orgId: ctx.orgId, customerId: c.id, channel: "email", purpose: "marketing", granted: i.marketingEmail, source: src });
    if (c.marketingSmsOptIn !== i.marketingSms) await setConsent(db, { orgId: ctx.orgId, customerId: c.id, channel: "sms", purpose: "marketing", granted: i.marketingSms, source: src });
    if (c.smsOptedOut !== i.smsOptOut) await setConsent(db, { orgId: ctx.orgId, customerId: c.id, channel: "sms", purpose: "transactional", granted: !i.smsOptOut, source: src });
    revalidatePath(`/admin/customers/${c.id}`);
    return { message: "Communication preferences saved." };
  });
}

async function assertMergeable(orgId: string, ids: string[], ctx: Awaited<ReturnType<typeof staffAction>>) {
  const db = await getDb();
  const rows = await db.select({ id: customers.id, locationId: customers.locationId, mergedIntoId: customers.mergedIntoId }).from(customers).where(and(eq(customers.orgId, orgId), inArray(customers.id, ids)));
  if (rows.length !== new Set(ids).size) throw notFound("Customer");
  if (rows.some((r) => r.mergedIntoId)) throw badRequest("One of these records was already merged. Refresh and try again.");
  if (rows.some((r) => !canAccessLocation(ctx, r.locationId))) throw forbidden();
}

export async function mergeCustomer(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ targetId: zf.uuid(), sourceId: z.string().uuid("Choose the customer to merge in") }), form, async ({ targetId, sourceId }) => {
    const ctx = await staffAction(["customers.update", "customers.delete"]);
    if (targetId === sourceId) throw badRequest("Choose a different customer to merge in.", { sourceId: "Pick another record" });
    await assertMergeable(ctx.orgId, [targetId, sourceId], ctx);
    const db = await getDb();
    await db.transaction(async (tx) => mergeCustomers(tx, ctx.orgId, targetId, sourceId, ctx.userId));
    revalidatePath(`/admin/customers/${targetId}`);
    revalidatePath("/admin/customers");
    return { message: "Customers merged. All records now point to this profile." };
  });
}

/** Merges every other record of a duplicate group into the chosen survivor in one transaction. */
export async function mergeCustomerGroup(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ targetId: z.string().uuid("Choose the record to keep"), memberIds: z.array(zf.uuid()).min(2) }), form, async ({ targetId, memberIds }) => {
    const ctx = await staffAction(["customers.update", "customers.delete"]);
    if (!memberIds.includes(targetId)) throw badRequest("Choose the record to keep from this group.");
    const sources = Array.from(new Set(memberIds.filter((id) => id !== targetId)));
    await assertMergeable(ctx.orgId, [targetId, ...sources], ctx);
    const db = await getDb();
    await db.transaction(async (tx) => {
      for (const s of sources) await mergeCustomers(tx, ctx.orgId, targetId, s, ctx.userId);
    });
    revalidatePath("/admin/customers/duplicates");
    revalidatePath("/admin/customers");
    return { message: `Merged ${sources.length} record${sources.length === 1 ? "" : "s"} into the surviving profile.`, data: { id: targetId } };
  });
}

/** Typeahead for <CustomerPicker>. Limited to the caller's allowed locations. */
export async function lookupCustomers(q: string, excludeId?: string): Promise<CustomerOption[]> {
  const ctx = await staffAction();
  if (!hasAnyPermission(ctx.permissions, ["customers.view", "estimates.create", "leads.create", "fleet.update", "inbox.view", "calendar.create"])) throw forbidden();
  const term = String(q ?? "").trim().slice(0, 80);
  if (term.length < 2) return [];
  const db = await getDb();
  const like = `%${term}%`;
  const digits = term.replace(/\D/g, "");
  const where: SQL[] = [
    eq(customers.orgId, ctx.orgId),
    isNull(customers.deletedAt),
    isNull(customers.mergedIntoId),
    or(
      ilike(customers.firstName, like),
      ilike(customers.lastName, like),
      ilike(customers.companyName, like),
      ilike(customers.email, like),
      sql`(coalesce(${customers.firstName}, '') || ' ' || coalesce(${customers.lastName}, '')) ilike ${like}`,
      digits.length >= 3 ? ilike(customers.phoneNormalized, `%${digits}%`) : undefined,
    )!,
  ];
  if (ctx.locationIds) where.push(or(inArray(customers.locationId, ctx.locationIds), isNull(customers.locationId))!);
  if (excludeId && /^[0-9a-f-]{36}$/i.test(excludeId)) where.push(ne(customers.id, excludeId));
  const rows = await db.select().from(customers).where(and(...where)).orderBy(asc(customers.lastName), asc(customers.firstName)).limit(10);
  return rows.map((c) => ({ id: c.id, name: customerName(c), email: c.email, phone: c.phone, fleetAccountId: c.fleetAccountId, locationId: c.locationId }));
}

const bulkSchema = z.object({
  ids: z.array(zf.uuid()).min(1, "Select at least one customer").max(500),
  op: z.enum(["tag", "untag", "assign"]),
  tag: zf.optStr(40),
  assignedTo: zf.optUuid(),
});

export async function bulkUpdateCustomers(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(bulkSchema, form, async (input) => {
    const ctx = await staffAction("customers.update");
    const db = await getDb();
    const where = and(
      eq(customers.orgId, ctx.orgId),
      inArray(customers.id, input.ids),
      isNull(customers.deletedAt),
      ctx.locationIds ? or(inArray(customers.locationId, ctx.locationIds), isNull(customers.locationId)) : undefined,
    );
    let summary: string;
    if (input.op === "assign") {
      if (input.assignedTo) {
        const [rep] = await db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.id, input.assignedTo), eq(users.orgId, ctx.orgId), eq(users.kind, "staff"), eq(users.isActive, true))).limit(1);
        if (!rep) throw badRequest("Choose an active team member.", { assignedTo: "Unknown user" });
        summary = `assigned to ${rep.name}`;
      } else summary = "unassigned";
      const res = await db.update(customers).set({ assignedTo: input.assignedTo, updatedAt: new Date() }).where(where).returning({ id: customers.id });
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "customers.bulk_assign", entityType: "customer", summary: `${res.length} customers ${summary}`, after: { ids: res.map((r) => r.id), assignedTo: input.assignedTo } });
      revalidatePath("/admin/customers");
      return { message: `${res.length} customer${res.length === 1 ? "" : "s"} ${summary}.` };
    }
    const tag = input.tag?.trim().toLowerCase().replace(/\s+/g, "-");
    if (!tag) throw badRequest("Enter a tag.", { tag: "Tag is required" });
    const res =
      input.op === "tag"
        ? await db
            .update(customers)
            .set({ tags: sql`case when ${customers.tags} ? ${tag} then ${customers.tags} else ${customers.tags} || jsonb_build_array(${tag}::text) end`, updatedAt: new Date() })
            .where(where)
            .returning({ id: customers.id })
        : await db
            .update(customers)
            .set({ tags: sql`${customers.tags} - ${tag}::text`, updatedAt: new Date() })
            .where(where)
            .returning({ id: customers.id });
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: `customers.bulk_${input.op}`, entityType: "customer", summary: `${input.op === "tag" ? "Tagged" : "Untagged"} ${res.length} customers “${tag}”`, after: { ids: res.map((r) => r.id), tag } });
    revalidatePath("/admin/customers");
    return { message: `${input.op === "tag" ? "Added" : "Removed"} tag “${tag}” ${input.op === "tag" ? "to" : "from"} ${res.length} customer${res.length === 1 ? "" : "s"}.` };
  });
}

export async function saveCustomerView(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ name: zf.req("View name", 60), query: zf.str(1000) }), form, async ({ name, query }) => {
    const ctx = await staffAction("customers.view");
    const sp = new URLSearchParams(query.replace(/^\?/, ""));
    sp.delete("page");
    const clean = sp.toString();
    if (!clean) throw badRequest("Apply a search or filter before saving a view.");
    const db = await getDb();
    await db.insert(savedViews).values({ orgId: ctx.orgId, userId: ctx.userId, module: "customers", name, query: clean });
    revalidatePath("/admin/customers");
    return { message: `Saved view “${name}”.` };
  });
}

export async function deleteCustomerView(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("customers.view");
    const db = await getDb();
    const res = await db.delete(savedViews).where(and(eq(savedViews.id, id), eq(savedViews.orgId, ctx.orgId), eq(savedViews.userId, ctx.userId))).returning({ id: savedViews.id });
    if (!res.length) throw notFound("Saved view");
    revalidatePath("/admin/customers");
    return { message: "View removed." };
  });
}

export async function uploadCustomerFile(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ customerId: zf.uuid(), caption: zf.optStr(200), visibility: z.enum(["internal", "customer"]) }), form, async (input) => {
    const ctx = await staffAction("customers.update");
    const db = await getDb();
    const [c] = await db.select({ id: customers.id, locationId: customers.locationId }).from(customers).where(and(eq(customers.id, input.customerId), eq(customers.orgId, ctx.orgId))).limit(1);
    if (!c) throw notFound("Customer");
    if (!canAccessLocation(ctx, c.locationId)) throw forbidden();
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) throw badRequest("Choose a file to upload.", { file: "Choose a file" });
    const row = await saveUpload(db, { orgId: ctx.orgId, userId: ctx.userId, entityType: "customer", entityId: c.id, file, caption: input.caption, visibility: input.visibility });
    await logActivity(db, { orgId: ctx.orgId, type: "file.uploaded", summary: `File uploaded: ${row.filename}`, customerId: c.id, userId: ctx.userId });
    revalidatePath(`/admin/customers/${c.id}`);
    return { message: "File uploaded." };
  });
}

/* ───────────────────────────── CSV import ───────────────────────────── */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const importSchema = z.object({
  csv: z.string().min(1, "Choose a CSV file first").max(3_000_000, "CSV is too large (3 MB max)"),
  filename: zf.optStr(200),
  duplicateMode: z.enum(["skip", "flag"]),
  locationId: zf.optUuid(),
  ...Object.fromEntries(IMPORT_FIELDS.map((f) => [`map_${f}`, zf.str(200).optional()])),
});

export async function importCustomers(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(importSchema, form, async (input) => {
    const ctx = await staffAction("customers.create");
    if (!canAccessLocation(ctx, input.locationId)) throw forbidden();
    const map = Object.fromEntries(IMPORT_FIELDS.map((f) => [f, String((input as Record<string, unknown>)[`map_${f}`] ?? "")])) as Record<(typeof IMPORT_FIELDS)[number], string>;
    if (!map.first_name && !map.last_name && !map.company) throw badRequest("Map at least one of first name, last name or company.");
    if (!map.email && !map.phone) throw badRequest("Map an email or phone column so duplicates can be detected.");
    const rows = parseCsv(input.csv);
    if (!rows.length) throw badRequest("The file has no data rows.");
    if (rows.length > 5000) throw badRequest("Import up to 5,000 rows at a time.");

    const db = await getDb();
    const typeByKey = new Map<string, (typeof CUSTOMER_TYPE_VALUES)[number]>();
    for (const t of CUSTOMER_TYPES) {
      typeByKey.set(t.value, t.value as (typeof CUSTOMER_TYPE_VALUES)[number]);
      typeByKey.set(t.label.toLowerCase(), t.value as (typeof CUSTOMER_TYPE_VALUES)[number]);
    }
    const errors: string[] = [];
    const seen = new Set<string>();
    let ok = 0;
    let failed = 0;
    let skipped = 0;
    let flagged = 0;
    for (const [i, r] of rows.entries()) {
      const rowNo = i + 2;
      const get = (k: keyof typeof map) => (map[k] ? (r[map[k]] ?? "").trim() : "");
      const firstName = get("first_name").slice(0, 80) || null;
      const lastName = get("last_name").slice(0, 80) || null;
      const companyName = get("company").slice(0, 120) || null;
      const email = get("email").toLowerCase().slice(0, 200) || null;
      const phone = get("phone").slice(0, 30) || null;
      if (!firstName && !lastName && !companyName) {
        failed++;
        errors.push(`Row ${rowNo}: missing a name or company.`);
        continue;
      }
      if (email && !EMAIL_RE.test(email)) {
        failed++;
        errors.push(`Row ${rowNo}: “${email}” is not a valid email.`);
        continue;
      }
      const phoneNormalized = normalizePhone(phone);
      if (phone && (!phoneNormalized || phoneNormalized.replace(/\D/g, "").length < 10)) {
        failed++;
        errors.push(`Row ${rowNo}: “${phone}” is not a valid phone number.`);
        continue;
      }
      const rawType = get("type").toLowerCase();
      let type: (typeof CUSTOMER_TYPE_VALUES)[number] = "individual";
      if (rawType) {
        const t = typeByKey.get(rawType) ?? typeByKey.get(rawType.replace(/\s+/g, "_"));
        if (t) type = t;
        else errors.push(`Row ${rowNo}: unknown type “${rawType}” — imported as Individual.`);
      }
      const tags = get("tags")
        .split(/[|;,]/)
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, 20);
      const keys = [email ? `e:${email}` : null, phoneNormalized ? `p:${phoneNormalized}` : null].filter(Boolean) as string[];
      const inFileDupe = keys.some((k) => seen.has(k));
      const existing = inFileDupe ? null : await findDuplicate(db, ctx.orgId, { email, phone });
      if (inFileDupe || existing) {
        const what = existing ? `matches existing customer ${customerName(existing)}` : "repeats an earlier row in this file";
        if (input.duplicateMode === "skip") {
          skipped++;
          errors.push(`Row ${rowNo}: ${what} — skipped.`);
          continue;
        }
        flagged++;
        tags.push("possible-duplicate");
      }
      keys.forEach((k) => seen.add(k));
      try {
        const [created] = await db
          .insert(customers)
          .values({ orgId: ctx.orgId, locationId: input.locationId, type, firstName, lastName, companyName, email, phone, phoneNormalized, leadSource: get("lead_source").slice(0, 60) || "import", tags: Array.from(new Set(tags)), referralCode: randomCode(7) })
          .returning({ id: customers.id });
        await logActivity(db, { orgId: ctx.orgId, type: "customer.created", summary: `Customer imported from ${input.filename ?? "CSV"}`, customerId: created.id, userId: ctx.userId });
        ok++;
      } catch (err) {
        failed++;
        errors.push(`Row ${rowNo}: could not be saved (${err instanceof Error ? err.message.slice(0, 120) : "database error"}).`);
      }
    }
    const status = ok === 0 ? "failed" : failed + skipped > 0 ? "partial" : "completed";
    const [job] = await db
      .insert(dataJobs)
      .values({ orgId: ctx.orgId, kind: "import", entity: "customers", status, filename: input.filename, rowsTotal: rows.length, rowsOk: ok, rowsFailed: failed + skipped, errors: errors.slice(0, 500), createdBy: ctx.userId })
      .returning();
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "customers.import", entityType: "data_job", entityId: job.id, summary: `Imported ${ok} of ${rows.length} customers (${skipped} duplicates skipped, ${failed} failed)` });
    revalidatePath("/admin/customers");
    revalidatePath("/admin/customers/import");
    return { message: `Import finished: ${ok} added, ${skipped} skipped, ${failed} failed.`, data: { jobId: job.id, total: rows.length, ok, skipped, failed, flagged, errors: errors.slice(0, 200) } };
  });
}
