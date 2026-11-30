import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "@/lib/db";

/**
 * Integration tests against a real (in-memory) Postgres: migrations + demo seed,
 * then the same service functions the app uses. Never touches ./data.
 */
process.env.PGLITE_DATA_DIR = "memory://";
process.env.DEMO_MODE = "true";
delete process.env.DATABASE_URL;
delete process.env.RESEND_API_KEY;
delete process.env.TWILIO_ACCOUNT_SID;
delete process.env.STRIPE_SECRET_KEY;

let db: Db;
let t: typeof import("@/lib/db/schema");
let orgId: string;
let ownerId: string;

beforeAll(async () => {
  const mod = await import("@/lib/db");
  db = await mod.getDb();
  t = await import("@/lib/db/schema");
  const [org] = await db.select().from(t.organizations).limit(1);
  orgId = org.id;
  const [owner] = await db.select().from(t.users).where(eq(t.users.email, "owner@tintit.example")).limit(1);
  ownerId = owner.id;
}, 180_000);

afterAll(async () => {
  const { closeDb } = await import("@/lib/db");
  await closeDb();
});

async function anyCustomerWithVehicle() {
  const [row] = await db
    .select({ c: t.customers, v: t.vehicles })
    .from(t.customers)
    .innerJoin(t.vehicles, eq(t.vehicles.customerId, t.customers.id))
    .where(and(eq(t.customers.orgId, orgId), eq(t.vehicles.make, "Toyota")))
    .limit(1);
  return row;
}

async function mainLocation() {
  const [loc] = await db.select().from(t.locations).where(eq(t.locations.slug, "main-studio")).limit(1);
  return loc;
}

describe("booking", () => {
  it("prevents simultaneous double-booking of the same bay and technician", async () => {
    const { createAppointment } = await import("@/lib/services/booking");
    const loc = await mainLocation();
    const [bay] = await db.select().from(t.installationBays).where(eq(t.installationBays.locationId, loc.id)).limit(1);
    const [tech] = await db.select().from(t.users).where(eq(t.users.email, "installer@tintit.example")).limit(1);
    const { c } = await anyCustomerWithVehicle();
    const startsAt = new Date(Date.now() + 40 * 86400_000);
    startsAt.setUTCHours(15, 0, 0, 0);
    const attempt = () =>
      db.transaction((tx) =>
        createAppointment(tx, orgId, { locationId: loc.id, startsAt, durationMin: 120, customerId: c.id, title: "Race test", createdVia: "staff", depositCents: 0, bayId: bay.id, technicianId: tech.id }),
      );
    const results = await Promise.allSettled([attempt(), attempt(), attempt()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(rejected).toHaveLength(2);
    expect(String(rejected[0].reason?.message)).toMatch(/overlap/i);
  });

  it("frees the slot when an appointment is cancelled", async () => {
    const { createAppointment, cancelAppointment } = await import("@/lib/services/booking");
    const loc = await mainLocation();
    const [bay] = await db.select().from(t.installationBays).where(eq(t.installationBays.locationId, loc.id)).limit(1);
    const { c } = await anyCustomerWithVehicle();
    const startsAt = new Date(Date.now() + 41 * 86400_000);
    startsAt.setUTCHours(15, 0, 0, 0);
    const input = { locationId: loc.id, startsAt, durationMin: 60, customerId: c.id, title: "Cancel test", createdVia: "staff" as const, depositCents: 0, bayId: bay.id, technicianId: null };
    const a = await createAppointment(db, orgId, input);
    await cancelAppointment(db, orgId, a.id, "test", { byCustomer: false });
    const b = await createAppointment(db, orgId, input);
    expect(b.id).not.toBe(a.id);
  });
});

describe("estimates → jobs → payments", () => {
  it("runs the automotive lifecycle with versioning, approval locking and deposits", async () => {
    const { createAutomotiveEstimate, reviseEstimate, acceptEstimate, getEstimateFull } = await import("@/lib/services/estimates");
    const loc = await mainLocation();
    const { c, v } = await anyCustomerWithVehicle();
    const films = await db.select().from(t.filmProducts).where(and(eq(t.filmProducts.orgId, orgId), eq(t.filmProducts.application, "automotive")));
    const { estimate } = await createAutomotiveEstimate(db, { orgId, userId: ownerId }, {
      customerId: c.id,
      vehicleId: v.id,
      locationId: loc.id,
      vehicleClassId: v.vehicleClassId!,
      filmIds: films.map((f) => f.id),
      quote: { coverage: ["front_two", "rear_sides", "rear_windshield"], removal: [], vlt: 20 },
      source: "test",
    });
    expect(estimate.totalCents).toBeGreaterThan(0);
    const v2 = await reviseEstimate(db, { orgId, userId: ownerId }, estimate.id, [{ name: "Custom", isRecommended: true, items: [{ description: "Full vehicle ceramic", quantity: 1, unitPriceCents: 40000, taxable: true }] }], "Price match");
    expect(v2).toBe(2);
    const full = await getEstimateFull(db, orgId, estimate.id);
    expect(full.versions).toHaveLength(2);
    await db.update(t.estimates).set({ status: "sent" }).where(eq(t.estimates.id, estimate.id));
    const res = await db.transaction((tx) => acceptEstimate(tx, orgId, { estimateId: estimate.id, optionId: full.options[0].id, signerName: "Test Signer", signatureKind: "typed", signatureData: "Test Signer" }));
    expect(res.jobId).toBeTruthy();
    expect(res.depositInvoiceId).toBeTruthy();
    const again = await acceptEstimate(db, orgId, { estimateId: estimate.id, optionId: full.options[0].id, signerName: "x", signatureKind: "typed", signatureData: "x" });
    expect(again.alreadyAccepted).toBe(true);
    await expect(reviseEstimate(db, { orgId, userId: ownerId }, estimate.id, [{ name: "x", items: [{ description: "x", quantity: 1, unitPriceCents: 1, taxable: true }] }], "after accept")).rejects.toThrow(/locked/i);
    const [locked] = await db.select().from(t.estimateVersions).where(and(eq(t.estimateVersions.estimateId, estimate.id), eq(t.estimateVersions.version, 2)));
    expect(locked.lockedAt).toBeTruthy();
  });

  it("refuses to accept expired estimates", async () => {
    const { acceptEstimate } = await import("@/lib/services/estimates");
    const [est] = await db.select().from(t.estimates).where(and(eq(t.estimates.orgId, orgId), eq(t.estimates.status, "sent"))).limit(1);
    await db.update(t.estimates).set({ validUntil: new Date(Date.now() - 86400_000) }).where(eq(t.estimates.id, est.id));
    const [opt] = await db.select().from(t.estimateOptions).where(eq(t.estimateOptions.estimateId, est.id)).limit(1);
    await expect(acceptEstimate(db, orgId, { estimateId: est.id, optionId: opt.id, signerName: "x", signatureKind: "typed", signatureData: "x" })).rejects.toThrow(/expired/i);
  });

  it("handles partial payments, duplicate webhooks and refunds idempotently", async () => {
    const { createInvoice, applyVerifiedPayment, startCheckout, refundPayment, getInvoiceRow } = await import("@/lib/services/billing");
    const { processCheckoutCompleted } = await import("@/lib/services/payment-events");
    const { c } = await anyCustomerWithVehicle();
    const inv = await createInvoice(db, { orgId, userId: ownerId }, { customerId: c.id, lines: [{ description: "Test", quantity: 1, unitPriceCents: 10000, taxable: false }], taxRateBps: 0 });
    await applyVerifiedPayment(db, { orgId, invoiceId: inv.id, amountCents: 4000, provider: "manual", providerRef: null, idempotencyKey: `t-${inv.id}-1`, method: "cash" });
    expect((await getInvoiceRow(db, orgId, inv.id)).status).toBe("partially_paid");
    const dupe = await applyVerifiedPayment(db, { orgId, invoiceId: inv.id, amountCents: 4000, provider: "manual", providerRef: null, idempotencyKey: `t-${inv.id}-1`, method: "cash" });
    expect(dupe.duplicate).toBe(true);

    const checkout = await startCheckout(db, orgId, inv.id, { returnToken: "x".repeat(24) });
    expect(checkout.provider).toBe("sandbox");
    const evt = { provider: "sandbox" as const, eventId: "evt_test_1", sessionId: checkout.sessionId, paymentRef: "pi_test_1", amountCents: 6000, raw: {} };
    expect((await processCheckoutCompleted(db, evt)).status).toBe("processed");
    expect((await processCheckoutCompleted(db, evt)).status).toBe("duplicate");
    expect((await processCheckoutCompleted(db, { ...evt, eventId: "evt_test_2" })).status).toBe("duplicate");
    const paid = await getInvoiceRow(db, orgId, inv.id);
    expect(paid.paidCents).toBe(10000);
    expect(paid.status).toBe("paid");

    const [cash] = await db.select().from(t.payments).where(eq(t.payments.idempotencyKey, `t-${inv.id}-1`));
    await refundPayment(db, { orgId, userId: ownerId }, cash.id, 1500, "Partial refund");
    const after = await getInvoiceRow(db, orgId, inv.id);
    expect(after.paidCents).toBe(8500);
    expect(after.refundedCents).toBe(1500);
    expect(after.status).toBe("partially_paid");
    await expect(refundPayment(db, { orgId, userId: ownerId }, cash.id, 5000, "too much")).rejects.toThrow();
  });

  it("rejects a checkout event whose amount doesn't match the session", async () => {
    const { createInvoice, startCheckout } = await import("@/lib/services/billing");
    const { processCheckoutCompleted } = await import("@/lib/services/payment-events");
    const { c } = await anyCustomerWithVehicle();
    const inv = await createInvoice(db, { orgId }, { customerId: c.id, lines: [{ description: "T", quantity: 1, unitPriceCents: 5000, taxable: false }], taxRateBps: 0 });
    const co = await startCheckout(db, orgId, inv.id, { returnToken: "y".repeat(24) });
    await expect(processCheckoutCompleted(db, { provider: "sandbox", eventId: "evt_bad", sessionId: co.sessionId, paymentRef: null, amountCents: 1, raw: {} })).rejects.toThrow(/mismatch/);
    const [row] = await db.select().from(t.invoices).where(eq(t.invoices.id, inv.id));
    expect(row.paidCents).toBe(0);
  });
});

describe("production rules", () => {
  it("blocks skipping mandatory inspections unless a manager overrides with a reason", async () => {
    const { transitionJob } = await import("@/lib/services/jobs");
    const [job] = await db.select().from(t.jobs).where(and(eq(t.jobs.orgId, orgId), eq(t.jobs.status, "scheduled"))).limit(1);
    await expect(transitionJob(db, { orgId, userId: ownerId, canOverride: false }, job.id, "installation")).rejects.toThrow(/skips required steps/);
    await expect(transitionJob(db, { orgId, userId: ownerId, canOverride: false }, job.id, "installation", { override: true, reason: "x" })).rejects.toThrow(/managers/);
    await expect(transitionJob(db, { orgId, userId: ownerId, canOverride: true }, job.id, "installation", { override: true })).rejects.toThrow(/reason/);
    const moved = await transitionJob(db, { orgId, userId: ownerId, canOverride: true }, job.id, "installation", { override: true, reason: "Customer pre-inspected on site" });
    expect(moved.status).toBe("installation");
    const [hist] = await db.select().from(t.jobStatusHistory).where(and(eq(t.jobStatusHistory.jobId, job.id), eq(t.jobStatusHistory.isOverride, true)));
    expect(hist.reason).toMatch(/pre-inspected/);
  });

  it("requires a passed QC before completion and creates correction tasks for failures", async () => {
    const { startQc, completeQc, transitionJob } = await import("@/lib/services/jobs");
    const [job] = await db.select().from(t.jobs).where(and(eq(t.jobs.orgId, orgId), eq(t.jobs.status, "installation"))).limit(1);
    const actor = { orgId, userId: ownerId, canOverride: false };
    const qc = await startQc(db, actor, job.id);
    const items = await db.select().from(t.inspectionItems).where(eq(t.inspectionItems.inspectionId, qc.id));
    const results = Object.fromEntries(items.map((i, idx) => [i.id, { result: (idx === 0 ? "fail" : "pass") as "fail" | "pass", note: idx === 0 ? "Wrong shade" : null }]));
    const r = await completeQc(db, actor, qc.id, results);
    expect(r.status).toBe("failed");
    const [after] = await db.select().from(t.jobs).where(eq(t.jobs.id, job.id));
    expect(after.status).toBe("correction_required");
    const tasks = await db.select().from(t.tasks).where(and(eq(t.tasks.relatedId, job.id), eq(t.tasks.department, "production")));
    expect(tasks.length).toBeGreaterThan(0);
    await expect(transitionJob(db, actor, job.id, "completed")).rejects.toThrow();
  });
});

describe("inventory", () => {
  it("prevents consuming more film than a roll holds and tracks job material cost", async () => {
    const { consumeForJob } = await import("@/lib/services/inventory");
    const [roll] = await db.select().from(t.filmRolls).where(and(eq(t.filmRolls.orgId, orgId), sql`${t.filmRolls.remainingFt} > 10`)).limit(1);
    const [job] = await db.select().from(t.jobs).where(and(eq(t.jobs.orgId, orgId), eq(t.jobs.locationId, roll.locationId))).limit(1);
    await expect(consumeForJob(db, { orgId, jobId: job.id, itemId: roll.itemId, rollId: roll.id, quantity: roll.remainingFt + 50, userId: ownerId })).rejects.toThrow(/remaining|on hand/);
    const before = job.actualMaterialCents;
    await consumeForJob(db, { orgId, jobId: job.id, itemId: roll.itemId, rollId: roll.id, quantity: 5, userId: ownerId });
    const [after] = await db.select().from(t.jobs).where(eq(t.jobs.id, job.id));
    expect(after.actualMaterialCents).toBeGreaterThan(before);
    const [r2] = await db.select().from(t.filmRolls).where(eq(t.filmRolls.id, roll.id));
    expect(r2.remainingFt).toBeCloseTo(roll.remainingFt - 5, 5);
  });

  it("releases reservations when a job is cancelled", async () => {
    const { reserveForJob } = await import("@/lib/services/inventory");
    const { transitionJob } = await import("@/lib/services/jobs");
    const [job] = await db.select().from(t.jobs).where(and(eq(t.jobs.orgId, orgId), eq(t.jobs.status, "awaiting_deposit"))).limit(1);
    const [item] = await db.select().from(t.inventoryItems).where(and(eq(t.inventoryItems.orgId, orgId), eq(t.inventoryItems.sku, "TL-BLADE"))).limit(1);
    const res = await reserveForJob(db, { orgId, jobId: job.id, itemId: item.id, quantity: 1 });
    await transitionJob(db, { orgId, userId: ownerId, canOverride: false }, job.id, "cancelled");
    const [r] = await db.select().from(t.materialReservations).where(eq(t.materialReservations.id, res.id));
    expect(r.status).toBe("released");
  });
});

describe("communications & consent", () => {
  it("blocks SMS to opted-out customers and marketing without consent; never fakes delivery", async () => {
    const { sendToCustomer, setConsent } = await import("@/lib/services/messaging");
    const { c } = await anyCustomerWithVehicle();
    await setConsent(db, { orgId, customerId: c.id, channel: "sms", purpose: "transactional", granted: false, source: "test" });
    const blocked = await sendToCustomer(db, { orgId, customerId: c.id, channel: "sms", category: "transactional", body: "hi" });
    expect(blocked.status).toBe("blocked_consent");
    await setConsent(db, { orgId, customerId: c.id, channel: "email", purpose: "marketing", granted: false, source: "test" });
    const mkt = await sendToCustomer(db, { orgId, customerId: c.id, channel: "email", category: "marketing", body: "promo" });
    expect(mkt.status).toBe("blocked_consent");
    const tx = await sendToCustomer(db, { orgId, customerId: c.id, channel: "email", category: "transactional", body: "receipt" });
    expect(tx.status).toBe("not_configured");
  });
});

describe("guest access tokens", () => {
  it("are scoped, expiring and revocable", async () => {
    const { issueToken, resolveToken, revokeTokensFor } = await import("@/lib/auth/tokens");
    const [est] = await db.select().from(t.estimates).limit(1);
    const raw = await issueToken(db, { orgId, scope: "estimate", entityId: est.id, customerId: est.customerId });
    expect((await resolveToken(db, raw, "estimate"))?.entityId).toBe(est.id);
    expect(await resolveToken(db, raw, "invoice")).toBeNull();
    expect(await resolveToken(db, "not-a-real-token-at-all", "estimate")).toBeNull();
    const short = await issueToken(db, { orgId, scope: "estimate", entityId: est.id, ttlHours: -1 });
    expect(await resolveToken(db, short, "estimate")).toBeNull();
    await revokeTokensFor(db, est.id, "estimate");
    expect(await resolveToken(db, raw, "estimate")).toBeNull();
    const once = await issueToken(db, { orgId, scope: "portal_login", customerId: est.customerId });
    expect(await resolveToken(db, once, "portal_login")).not.toBeNull();
    expect(await resolveToken(db, once, "portal_login")).toBeNull();
  });
});

describe("warranty claims", () => {
  it("moves through review, approval and a replacement job, isolated per customer", async () => {
    const { submitClaim, updateClaim, createReplacementJob } = await import("@/lib/services/warranty");
    const [w] = await db.select().from(t.warranties).where(eq(t.warranties.orgId, orgId)).limit(1);
    const [other] = await db.select().from(t.customers).where(and(eq(t.customers.orgId, orgId), sql`${t.customers.id} <> ${w.customerId}`)).limit(1);
    await expect(submitClaim(db, { orgId, warrantyId: w.id, customerId: other.id, issueType: "Peeling", description: "x" })).rejects.toThrow(/not found/i);
    const claim = await submitClaim(db, { orgId, warrantyId: w.id, customerId: w.customerId, issueType: "Peeling", description: "Edge lifting" });
    await expect(updateClaim(db, { orgId, userId: ownerId }, claim.id, "resolved", null, true)).rejects.toThrow();
    await updateClaim(db, { orgId, userId: ownerId }, claim.id, "under_review", "Reviewing", true);
    await updateClaim(db, { orgId, userId: ownerId }, claim.id, "approved", "Covered", true);
    const jobId = await createReplacementJob(db, { orgId, userId: ownerId }, claim.id);
    const [job] = await db.select().from(t.jobs).where(eq(t.jobs.id, jobId));
    expect(job.kind).toBe("warranty");
    expect(job.priceTotalCents).toBe(0);
  });
});

describe("automations", () => {
  it("queues steps for matching events, runs them in test mode and stops on objective events", async () => {
    const { emitEvent, processDueJobs } = await import("@/lib/services/automation");
    const { c } = await anyCustomerWithVehicle();
    const [est] = await db.select().from(t.estimates).where(eq(t.estimates.customerId, c.id)).limit(1);
    await emitEvent(db, { orgId, type: "estimate.sent", entityType: "estimate", entityId: est.id, payload: { estimateId: est.id, customerId: c.id } });
    const [auto] = await db.select().from(t.automations).where(eq(t.automations.key, "estimate_follow_up"));
    const [run] = await db.select().from(t.automationRuns).where(and(eq(t.automationRuns.automationId, auto.id), eq(t.automationRuns.entityKey, `customer:${c.id}`))).orderBy(sql`created_at desc`).limit(1);
    expect(run.status).toBe("running");
    await emitEvent(db, { orgId, type: "estimate.accepted", entityType: "estimate", entityId: est.id, payload: { estimateId: est.id, customerId: c.id } });
    const [stopped] = await db.select().from(t.automationRuns).where(eq(t.automationRuns.id, run.id));
    expect(stopped.status).toBe("cancelled");

    await emitEvent(db, { orgId, type: "appointment.confirmed", entityType: "appointment", entityId: null, payload: { customerId: c.id } });
    await processDueJobs(db, 50);
    const msgs = await db.select().from(t.messages).where(eq(t.messages.templateKey, "booking_confirmed"));
    expect(msgs.length).toBeGreaterThan(0);
    expect(msgs.every((m) => ["test_mode", "blocked_consent", "failed"].includes(m.status))).toBe(true);
  });
});
