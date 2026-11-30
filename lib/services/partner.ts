import { and, asc, desc, eq, inArray, ne, notInArray, sql } from "drizzle-orm";
import type { Db, DbOrTx } from "@/lib/db";
import { customers, estimateOptions, filmProducts, fleetAccounts, invoices, jobs, locations, paymentAllocations, payments, vehicles, warranties } from "@/lib/db/schema";
import { createAutomotiveEstimate, acceptEstimate } from "./estimates";
import { balanceOf, voidInvoice } from "./billing";
import { notify } from "./core";
import { resolveVehicleClass } from "./catalog";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { isCoverageKey, type CoverageKey } from "@/lib/catalog/coverage";
import { parseCsv, vehicleLabel } from "@/lib/utils";

/**
 * Dealer & fleet partner portal. Every query is scoped to (orgId, fleetAccountId)
 * from the partner session — never from request input.
 */

export type PartnerScope = { orgId: string; fleetAccountId: string };

export async function partnerAccount(db: DbOrTx, s: PartnerScope) {
  const [acct] = await db.select().from(fleetAccounts).where(and(eq(fleetAccounts.id, s.fleetAccountId), eq(fleetAccounts.orgId, s.orgId))).limit(1);
  if (!acct) throw notFound("Account");
  return acct;
}

const OPEN = ["sent", "unpaid", "partially_paid", "overdue"] as const;

export async function partnerDashboard(db: DbOrTx, s: PartnerScope) {
  const account = await partnerAccount(db, s);
  const open = await db.select().from(invoices).where(and(eq(invoices.orgId, s.orgId), eq(invoices.fleetAccountId, s.fleetAccountId), inArray(invoices.status, [...OPEN])));
  const [{ n: vehicleCount }] = await db.select({ n: sql<number>`count(*)::int` }).from(vehicles).where(and(eq(vehicles.orgId, s.orgId), eq(vehicles.fleetAccountId, s.fleetAccountId)));
  const jobRows = await db
    .select({ status: jobs.status, n: sql<number>`count(*)::int` })
    .from(jobs)
    .where(and(eq(jobs.orgId, s.orgId), eq(jobs.fleetAccountId, s.fleetAccountId), notInArray(jobs.status, ["closed", "cancelled", "delivered"])))
    .groupBy(jobs.status);
  const recentInvoices = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.orgId, s.orgId), eq(invoices.fleetAccountId, s.fleetAccountId), ne(invoices.status, "draft")))
    .orderBy(desc(invoices.createdAt))
    .limit(5);
  return {
    account,
    openBalanceCents: open.reduce((sum, i) => sum + balanceOf(i), 0),
    overdueCount: open.filter((i) => i.status === "overdue" || (i.dueAt && i.dueAt < new Date())).length,
    vehicleCount,
    jobsByStatus: jobRows,
    recentInvoices,
  };
}

export async function partnerVehicles(db: DbOrTx, s: PartnerScope) {
  return db.select().from(vehicles).where(and(eq(vehicles.orgId, s.orgId), eq(vehicles.fleetAccountId, s.fleetAccountId))).orderBy(asc(vehicles.unitNumber), desc(vehicles.createdAt));
}

/** The account's billing contact (the partner user's customer, else the first linked customer). */
export async function partnerBillTo(db: DbOrTx, s: PartnerScope, preferredCustomerId: string | null) {
  if (preferredCustomerId) {
    const [c] = await db.select().from(customers).where(and(eq(customers.id, preferredCustomerId), eq(customers.orgId, s.orgId), eq(customers.fleetAccountId, s.fleetAccountId))).limit(1);
    if (c) return c;
  }
  const [c] = await db.select().from(customers).where(and(eq(customers.orgId, s.orgId), eq(customers.fleetAccountId, s.fleetAccountId))).orderBy(asc(customers.createdAt)).limit(1);
  if (!c) throw conflict("Your account has no billing contact yet. Please contact the shop.");
  return c;
}

export type VehicleRowInput = { year: number | null; make: string; model: string; vin: string | null; unitNumber: string | null; color: string | null; vehicleClassId?: string | null };

export async function addFleetVehicle(db: DbOrTx, s: PartnerScope, customerId: string, v: VehicleRowInput) {
  if (v.vin) {
    const [dupe] = await db.select({ id: vehicles.id }).from(vehicles).where(and(eq(vehicles.orgId, s.orgId), eq(vehicles.fleetAccountId, s.fleetAccountId), eq(vehicles.vin, v.vin))).limit(1);
    if (dupe) throw badRequest(`VIN ${v.vin} is already on your account.`, { vin: "Already on file" });
  }
  const vehicleClassId = v.vehicleClassId ?? (await resolveVehicleClass(db, s.orgId, v.make, v.model, null));
  const [row] = await db
    .insert(vehicles)
    .values({ orgId: s.orgId, fleetAccountId: s.fleetAccountId, customerId, year: v.year, make: v.make, model: v.model, vin: v.vin, unitNumber: v.unitNumber, color: v.color, vehicleClassId })
    .returning();
  return row;
}

const MAX_ROWS = 500;

/** CSV columns: year, make, model, vin, unit_number, color. Valid rows are inserted; each bad row is reported. */
export async function importFleetVehicles(db: Db, s: PartnerScope, customerId: string, csv: string) {
  const rows = parseCsv(csv.replace(/^\uFEFF/, "")).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.trim().toLowerCase().replace(/\s+/g, "_"), v])));
  if (!rows.length) throw badRequest("The file has no data rows. The first row must be the header: year,make,model,vin,unit_number,color");
  if (rows.length > MAX_ROWS) throw badRequest(`Upload up to ${MAX_ROWS} vehicles at a time.`);
  const keys = Object.keys(rows[0]);
  if (!keys.includes("make") || !keys.includes("model")) throw badRequest("Missing required columns. Use the header: year,make,model,vin,unit_number,color");

  const existing = new Set((await partnerVehicles(db, s)).map((v) => v.vin).filter(Boolean) as string[]);
  const seen = new Set<string>();
  const thisYear = new Date().getFullYear();
  const valid: VehicleRowInput[] = [];
  const errors: { row: number; message: string }[] = [];
  rows.forEach((r, i) => {
    const line = i + 2;
    const problems: string[] = [];
    const yearRaw = (r.year ?? "").trim();
    const year = yearRaw ? Number(yearRaw) : null;
    if (yearRaw && (!Number.isInteger(year) || year! < 1950 || year! > thisYear + 1)) problems.push(`year "${yearRaw}" is not valid`);
    const make = (r.make ?? "").trim();
    const model = (r.model ?? "").trim();
    if (!make) problems.push("make is required");
    if (!model) problems.push("model is required");
    if (make.length > 60 || model.length > 80) problems.push("make or model is too long");
    const vin = (r.vin ?? "").trim().toUpperCase() || null;
    if (vin && !/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) problems.push(`VIN "${vin}" must be 17 letters/numbers (no I, O or Q)`);
    if (vin && existing.has(vin)) problems.push(`VIN ${vin} is already on your account`);
    if (vin && seen.has(vin)) problems.push(`VIN ${vin} appears twice in this file`);
    const unitNumber = (r.unit_number ?? r.unit ?? "").trim().slice(0, 30) || null;
    const color = (r.color ?? "").trim().slice(0, 40) || null;
    if (problems.length) errors.push({ row: line, message: problems.join("; ") });
    else {
      if (vin) seen.add(vin);
      valid.push({ year, make, model, vin, unitNumber, color });
    }
  });
  if (valid.length) {
    await db.transaction(async (tx) => {
      for (const v of valid) await addFleetVehicle(tx, s, customerId, v);
    });
  }
  return { total: rows.length, inserted: valid.length, errors };
}

export type FleetRequestInput = {
  vehicles: { vehicleId: string; vehicleClassId: string | null }[];
  coverage: CoverageKey[];
  filmId: string;
  vlt: number | null;
  poNumber: string | null;
  preferredDates: string | null;
  notes: string | null;
};

export type FleetRequestResult = { vehicleId: string; label: string; status: "submitted" | "review" | "error"; message?: string; estimateNumber?: string; jobNumber?: string; totalCents?: number };

/**
 * One estimate per vehicle at account pricing, approved by the partner user.
 * Accounts are billed on terms, so any deposit invoice is voided and the job
 * goes to "pending" for staff to schedule.
 */
export async function createFleetRequests(db: Db, s: PartnerScope, actor: { userId: string; name: string; email: string; customerId: string | null; ip: string | null; userAgent: string | null }, input: FleetRequestInput) {
  const acct = await partnerAccount(db, s);
  if (acct.status !== "active") throw conflict("This account is on hold. Please contact the shop.");
  if (acct.poRequired && !input.poNumber) throw badRequest("A PO number is required for your account.", { poNumber: "PO number required" });
  const coverage = input.coverage.filter(isCoverageKey);
  if (!coverage.length) throw badRequest("Choose at least one window.", { coverage: "Choose windows" });
  if (!input.vehicles.length) throw badRequest("Select at least one vehicle.", { vehicles: "Select vehicles" });
  const [film] = await db.select().from(filmProducts).where(and(eq(filmProducts.id, input.filmId), eq(filmProducts.orgId, s.orgId), eq(filmProducts.isActive, true))).limit(1);
  if (!film) throw badRequest("Choose a film.", { filmId: "Choose a film" });
  if (input.vlt !== null && film.vltOptions.length && !film.vltOptions.includes(input.vlt)) throw badRequest(`${film.name} isn't offered in ${input.vlt}%.`, { vlt: "Not offered for this film" });
  const billTo = await partnerBillTo(db, s, actor.customerId);
  const [loc] = acct.locationId
    ? await db.select().from(locations).where(eq(locations.id, acct.locationId)).limit(1)
    : await db.select().from(locations).where(and(eq(locations.orgId, s.orgId), eq(locations.isActive, true))).orderBy(asc(locations.name)).limit(1);
  if (!loc) throw conflict("No studio is available for your account.");

  const results: FleetRequestResult[] = [];
  for (const sel of input.vehicles) {
    try {
      const r = await db.transaction(async (tx) => {
        const [v] = await tx.select().from(vehicles).where(and(eq(vehicles.id, sel.vehicleId), eq(vehicles.orgId, s.orgId), eq(vehicles.fleetAccountId, s.fleetAccountId))).limit(1);
        if (!v) throw notFound("Vehicle");
        const classId = sel.vehicleClassId ?? v.vehicleClassId;
        if (!classId) throw badRequest("Choose a vehicle type for this unit.");
        if (classId !== v.vehicleClassId) await tx.update(vehicles).set({ vehicleClassId: classId }).where(eq(vehicles.id, v.id));
        const label = [v.unitNumber, vehicleLabel(v)].filter(Boolean).join(" · ");
        const est = await createAutomotiveEstimate(tx, { orgId: s.orgId, userId: actor.userId }, {
          customerId: billTo.id,
          vehicleId: v.id,
          locationId: loc.id,
          vehicleClassId: classId,
          filmIds: [film.id],
          recommendedFilmId: film.id,
          quote: { coverage, removal: [], vlt: input.vlt },
          fleetAccountId: s.fleetAccountId,
          source: "partner",
          notesCustomer: input.preferredDates ? `Preferred dates: ${input.preferredDates}` : null,
          notesInternal: [`Partner request by ${actor.name}`, input.poNumber ? `PO ${input.poNumber}` : null, input.notes].filter(Boolean).join(" · "),
        });
        if (est.requiresReview) return { vehicleId: v.id, label, status: "review" as const, estimateNumber: est.estimate.number, message: est.reviewReasons[0] ?? "Needs a quick review by the shop." };
        const [opt] = await tx.select().from(estimateOptions).where(and(eq(estimateOptions.estimateId, est.estimate.id), eq(estimateOptions.version, 1))).orderBy(asc(estimateOptions.position)).limit(1);
        const acc = await acceptEstimate(tx, s.orgId, { estimateId: est.estimate.id, optionId: opt.id, signerName: actor.name, signerEmail: actor.email, signatureKind: "typed", signatureData: actor.name, ip: actor.ip, userAgent: actor.userAgent });
        if (acc.depositInvoiceId) await voidInvoice(tx, { orgId: s.orgId, userId: actor.userId }, acc.depositInvoiceId, "Fleet account — billed on terms");
        const [job] = await tx.update(jobs).set({ status: "pending", poNumber: input.poNumber, updatedAt: new Date() }).where(eq(jobs.id, acc.jobId!)).returning();
        return { vehicleId: v.id, label, status: "submitted" as const, estimateNumber: est.estimate.number, jobNumber: job.number, totalCents: opt.totalCents };
      });
      results.push(r);
    } catch (err) {
      results.push({ vehicleId: sel.vehicleId, label: "Vehicle", status: "error", message: err instanceof Error ? err.message : "Could not create this request." });
    }
  }
  const ok = results.filter((r) => r.status !== "error");
  if (ok.length) {
    await notify(db, {
      orgId: s.orgId,
      title: `${acct.name}: ${ok.length} install request${ok.length === 1 ? "" : "s"} to schedule`,
      body: ok.map((r) => `${r.label} (${r.jobNumber ?? r.estimateNumber})`).join(", ").slice(0, 400),
      link: "/admin/jobs",
      roleKeys: ["manager", "sales"],
      locationId: loc.id,
      level: "info",
    });
  }
  return results;
}

export async function partnerJobs(db: DbOrTx, s: PartnerScope) {
  return db
    .select({ j: jobs, v: vehicles, f: filmProducts })
    .from(jobs)
    .leftJoin(vehicles, eq(vehicles.id, jobs.vehicleId))
    .leftJoin(filmProducts, eq(filmProducts.id, jobs.filmProductId))
    .where(and(eq(jobs.orgId, s.orgId), eq(jobs.fleetAccountId, s.fleetAccountId)))
    .orderBy(desc(jobs.createdAt))
    .limit(200);
}

export async function partnerInvoices(db: DbOrTx, s: PartnerScope) {
  const rows = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.orgId, s.orgId), eq(invoices.fleetAccountId, s.fleetAccountId), ne(invoices.status, "draft")))
    .orderBy(desc(invoices.issuedAt));
  const pays = rows.length
    ? await db
        .select({ alloc: paymentAllocations, payment: payments })
        .from(paymentAllocations)
        .innerJoin(payments, eq(payments.id, paymentAllocations.paymentId))
        .where(inArray(paymentAllocations.invoiceId, rows.map((r) => r.id)))
        .orderBy(desc(payments.receivedAt))
    : [];
  return { invoices: rows, payments: pays };
}

export async function partnerHistory(db: DbOrTx, s: PartnerScope) {
  return db
    .select({ j: jobs, v: vehicles, f: filmProducts, w: warranties })
    .from(jobs)
    .leftJoin(vehicles, eq(vehicles.id, jobs.vehicleId))
    .leftJoin(filmProducts, eq(filmProducts.id, jobs.filmProductId))
    .leftJoin(warranties, eq(warranties.jobId, jobs.id))
    .where(and(eq(jobs.orgId, s.orgId), eq(jobs.fleetAccountId, s.fleetAccountId), inArray(jobs.status, ["completed", "ready_for_pickup", "delivered", "closed"])))
    .orderBy(desc(jobs.completedAt));
}
