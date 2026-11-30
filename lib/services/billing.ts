import { and, asc, eq, inArray, sql, desc } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import {
  checkoutSessions,
  creditNotes,
  customers,
  fleetAccounts,
  invoiceItems,
  invoices,
  jobs,
  paymentAllocations,
  payments,
  refunds,
  webhookEvents,
  type InvoiceStatus,
} from "@/lib/db/schema";
import { applyBps } from "@/lib/money";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { createCheckout, paymentProvider, refundStripe } from "@/lib/integrations/payments";
import { issueToken } from "@/lib/auth/tokens";
import { getSetting } from "@/lib/settings";
import { audit, logActivity, nextNumber } from "./core";
import { emitEvent } from "./automation";
import { confirmAfterDeposit } from "./booking";

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

export function balanceOf(inv: { totalCents: number; paidCents: number; creditedCents: number; refundedCents?: number }) {
  return Math.max(0, inv.totalCents - inv.paidCents - inv.creditedCents);
}

export function statusFor(inv: { totalCents: number; paidCents: number; creditedCents: number; status: InvoiceStatus; dueAt: Date | null; refundedCents: number }): InvoiceStatus {
  if (inv.status === "void") return "void";
  if (inv.status === "draft") return "draft";
  const bal = balanceOf(inv);
  if (inv.refundedCents > 0 && inv.paidCents <= 0) return "refunded";
  if (bal === 0 && inv.totalCents > 0) return "paid";
  if (inv.paidCents > 0) return "partially_paid";
  if (inv.dueAt && inv.dueAt < new Date()) return "overdue";
  return inv.status === "sent" ? "sent" : "unpaid";
}

export async function getInvoiceRow(db: DbOrTx, orgId: string, id: string) {
  const [inv] = await db.select().from(invoices).where(and(eq(invoices.id, id), eq(invoices.orgId, orgId))).limit(1);
  if (!inv) throw notFound("Invoice");
  return inv;
}

export type InvoiceLineInput = { description: string; quantity: number; unitPriceCents: number; taxable: boolean; jobId?: string | null };

export async function createInvoice(
  db: DbOrTx,
  actor: { orgId: string; userId?: string | null },
  input: { customerId: string; locationId?: string | null; jobId?: string | null; estimateId?: string | null; fleetAccountId?: string | null; kind?: (typeof invoices.$inferInsert)["kind"]; lines: InvoiceLineInput[]; taxRateBps: number; discountCents?: number; dueInDays?: number; poNumber?: string | null; notes?: string | null; issue?: boolean },
) {
  if (!input.lines.length) throw badRequest("Add at least one line.");
  const lines = input.lines.map((l) => ({ ...l, totalCents: Math.round(l.quantity * l.unitPriceCents) }));
  const subtotal = lines.reduce((s, l) => s + l.totalCents, 0);
  const discount = Math.min(Math.max(0, input.discountCents ?? 0), subtotal);
  const taxableGross = lines.filter((l) => l.taxable).reduce((s, l) => s + l.totalCents, 0);
  const taxableNet = subtotal > 0 ? taxableGross - Math.round((discount * taxableGross) / subtotal) : 0;
  const tax = applyBps(Math.max(0, taxableNet), input.taxRateBps);
  const total = subtotal - discount + tax;
  const number = await nextNumber(db, actor.orgId, "invoice");
  const issue = input.issue ?? true;
  const [inv] = await db
    .insert(invoices)
    .values({
      orgId: actor.orgId,
      locationId: input.locationId ?? null,
      number,
      kind: input.kind ?? "standard",
      status: issue ? "unpaid" : "draft",
      customerId: input.customerId,
      fleetAccountId: input.fleetAccountId ?? null,
      jobId: input.jobId ?? null,
      estimateId: input.estimateId ?? null,
      poNumber: input.poNumber ?? null,
      issuedAt: issue ? new Date() : null,
      dueAt: issue ? new Date(Date.now() + (input.dueInDays ?? 0) * 86400_000) : null,
      subtotalCents: subtotal,
      discountCents: discount,
      taxCents: tax,
      totalCents: total,
      notes: input.notes ?? null,
    })
    .returning();
  await db.insert(invoiceItems).values(lines.map((l, i) => ({ invoiceId: inv.id, description: l.description, quantity: l.quantity, unitPriceCents: l.unitPriceCents, totalCents: l.totalCents, taxable: l.taxable, jobId: l.jobId ?? null, position: i })));
  await logActivity(db, { orgId: actor.orgId, type: "invoice.created", summary: `Invoice ${number} created (${inv.kind})`, customerId: input.customerId, jobId: input.jobId, userId: actor.userId });
  return inv;
}

/**
 * Final invoice for a completed job: job items at the accepted price, minus
 * the deposit already paid (applied as a credit line, not a payment re-count).
 */
export async function createFinalInvoiceForJob(db: DbOrTx, actor: { orgId: string; userId?: string | null }, jobId: string) {
  const [job] = await db.select().from(jobs).where(and(eq(jobs.id, jobId), eq(jobs.orgId, actor.orgId))).limit(1);
  if (!job) throw notFound("Job");
  const [existing] = await db.select().from(invoices).where(and(eq(invoices.jobId, job.id), eq(invoices.kind, "final"), sql`${invoices.status} <> 'void'`)).limit(1);
  if (existing) return existing;
  if (job.fleetAccountId) return null; // fleet jobs roll into consolidated statements
  const { estimates, estimateItems, locations } = await import("@/lib/db/schema");
  const [loc] = await db.select().from(locations).where(eq(locations.id, job.locationId)).limit(1);
  let lines: InvoiceLineInput[] = [];
  let discountCents = 0;
  if (job.estimateId) {
    const [est] = await db.select().from(estimates).where(eq(estimates.id, job.estimateId)).limit(1);
    if (est?.selectedOptionId) {
      const items = await db.select().from(estimateItems).where(eq(estimateItems.optionId, est.selectedOptionId)).orderBy(asc(estimateItems.position));
      lines = items.filter((i) => i.totalCents > 0).map((i) => ({ description: i.description, quantity: i.quantity, unitPriceCents: i.unitPriceCents, taxable: i.taxable, jobId: job.id }));
      discountCents = -items.filter((i) => i.totalCents < 0).reduce((s, i) => s + i.totalCents, 0);
    }
  }
  if (!lines.length) lines = [{ description: job.title, quantity: 1, unitPriceCents: job.priceTotalCents, taxable: true, jobId: job.id }];
  const { changeOrders } = await import("@/lib/db/schema");
  const cos = await db.select().from(changeOrders).where(and(eq(changeOrders.jobId, job.id), eq(changeOrders.status, "approved")));
  for (const co of cos) lines.push({ description: `Change order: ${co.description}`, quantity: 1, unitPriceCents: co.amountCents, taxable: true, jobId: job.id });

  const inv = await createInvoice(db, actor, { customerId: job.customerId, locationId: job.locationId, jobId: job.id, estimateId: job.estimateId, kind: "final", lines, discountCents, taxRateBps: loc?.taxRateBps ?? 0, dueInDays: 1 });

  // Apply verified deposit payments as allocations against the final invoice.
  const deposits = await db.select().from(invoices).where(and(eq(invoices.jobId, job.id), eq(invoices.kind, "deposit"), eq(invoices.status, "paid")));
  let applied = 0;
  for (const dep of deposits) {
    const allocs = await db.select().from(paymentAllocations).where(eq(paymentAllocations.invoiceId, dep.id));
    const amount = Math.min(allocs.reduce((s, a) => s + a.amountCents, 0), inv.totalCents - applied);
    if (amount <= 0) continue;
    await db.insert(creditNotes).values({ orgId: actor.orgId, number: await nextNumber(db, actor.orgId, "credit_note"), invoiceId: inv.id, customerId: job.customerId, amountCents: amount, reason: `Deposit ${dep.number} applied`, createdBy: actor.userId ?? null });
    applied += amount;
  }
  if (applied > 0) {
    const [updated] = await db.update(invoices).set({ creditedCents: applied, updatedAt: new Date() }).where(eq(invoices.id, inv.id)).returning();
    const status = statusFor(updated);
    await db.update(invoices).set({ status }).where(eq(invoices.id, inv.id));
    if (status === "paid") await emitEvent(db, { orgId: actor.orgId, type: "invoice.paid", entityType: "invoice", entityId: inv.id, payload: { invoiceId: inv.id, customerId: inv.customerId, jobId: job.id } });
    return { ...updated, status };
  }
  return inv;
}

/** Monthly / ad-hoc statement for a dealership or fleet account: all uninvoiced completed jobs. */
export async function createConsolidatedInvoice(db: DbOrTx, actor: { orgId: string; userId?: string | null }, fleetAccountId: string, poNumber?: string | null) {
  const [acct] = await db.select().from(fleetAccounts).where(and(eq(fleetAccounts.id, fleetAccountId), eq(fleetAccounts.orgId, actor.orgId))).limit(1);
  if (!acct) throw notFound("Fleet account");
  const done = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.fleetAccountId, acct.id), inArray(jobs.status, ["completed", "ready_for_pickup", "delivered", "closed"])));
  const invoicedItems = done.length ? await db.select({ jobId: invoiceItems.jobId }).from(invoiceItems).innerJoin(invoices, eq(invoices.id, invoiceItems.invoiceId)).where(and(inArray(invoiceItems.jobId, done.map((j) => j.id)), sql`${invoices.status} <> 'void'`)) : [];
  const invoiced = new Set(invoicedItems.map((i) => i.jobId));
  const pending = done.filter((j) => !invoiced.has(j.id));
  if (!pending.length) throw conflict("No completed, uninvoiced jobs for this account.");
  const [billTo] = await db.select().from(customers).where(and(eq(customers.fleetAccountId, acct.id), eq(customers.orgId, actor.orgId))).limit(1);
  if (!billTo) throw conflict("Add a billing contact (customer) to this account first.");
  const { locations } = await import("@/lib/db/schema");
  const [loc] = await db.select().from(locations).where(eq(locations.id, pending[0].locationId)).limit(1);
  const taxRate = loc?.taxRateBps ?? 0;
  // Job totals already include tax; invoice pre-tax amounts and re-apply tax on the statement.
  const lines = pending.map((j) => ({ description: `${j.number} — ${j.title}`, quantity: 1, unitPriceCents: Math.round((j.priceTotalCents * 10000) / (10000 + taxRate)), taxable: true, jobId: j.id }));
  return createInvoice(db, actor, { customerId: billTo.id, fleetAccountId: acct.id, kind: "consolidated", lines, taxRateBps: taxRate, dueInDays: acct.paymentTermsDays, poNumber: poNumber ?? null, locationId: loc?.id, notes: `Statement for ${acct.name}. Terms: net ${acct.paymentTermsDays}.` });
}

export async function invoicePayLink(db: DbOrTx, orgId: string, invoiceId: string, customerId: string) {
  return `${appUrl()}/i/${await issueToken(db, { orgId, scope: "invoice", entityId: invoiceId, customerId })}`;
}

/** Starts hosted checkout for the invoice balance (or a smaller partial amount). */
export async function startCheckout(db: DbOrTx, orgId: string, invoiceId: string, opts: { returnToken: string; amountCents?: number }) {
  const inv = await getInvoiceRow(db, orgId, invoiceId);
  if (inv.status === "void" || inv.status === "draft") throw conflict("This invoice is not payable.");
  const balance = balanceOf(inv);
  if (balance <= 0) throw conflict("This invoice is already paid.");
  const amount = Math.min(balance, opts.amountCents ?? balance);
  if (amount < 50) throw badRequest("Minimum online payment is $0.50.");
  const [cust] = await db.select().from(customers).where(eq(customers.id, inv.customerId)).limit(1);
  const regional = await getSetting(db, orgId, "regional");
  const company = await getSetting(db, orgId, "company");
  const checkout = await createCheckout({
    invoiceId: inv.id,
    invoiceNumber: inv.number,
    amountCents: amount,
    currency: regional.currency,
    customerEmail: cust?.email,
    description: `${company.name} — ${inv.kind === "deposit" ? "Deposit" : "Invoice"} ${inv.number}`,
    successUrl: `${appUrl()}/i/${opts.returnToken}?checkout=success`,
    cancelUrl: `${appUrl()}/i/${opts.returnToken}?checkout=cancelled`,
    metadata: { orgId, invoiceId: inv.id, invoiceNumber: inv.number },
  });
  await db.insert(checkoutSessions).values({ orgId, invoiceId: inv.id, provider: checkout.provider, providerSessionId: checkout.sessionId, amountCents: amount, url: checkout.url });
  return checkout;
}

export type VerifiedPayment = {
  orgId: string;
  invoiceId: string;
  amountCents: number;
  provider: "stripe" | "sandbox" | "manual";
  providerRef: string | null;
  idempotencyKey: string;
  method: (typeof payments.$inferInsert)["method"];
  feeCents?: number;
  reference?: string | null;
  notes?: string | null;
  recordedBy?: string | null;
};

/**
 * The only path that marks money as received. Idempotent on idempotencyKey and
 * (provider, providerRef). Must run inside a transaction.
 */
export async function applyVerifiedPayment(db: DbOrTx, p: VerifiedPayment) {
  const [dupe] = await db.select().from(payments).where(eq(payments.idempotencyKey, p.idempotencyKey)).limit(1);
  if (dupe) return { payment: dupe, duplicate: true };
  if (p.providerRef) {
    const [dupe2] = await db.select().from(payments).where(and(eq(payments.provider, p.provider), eq(payments.providerRef, p.providerRef))).limit(1);
    if (dupe2) return { payment: dupe2, duplicate: true };
  }
  const inv = await getInvoiceRow(db, p.orgId, p.invoiceId);
  if (inv.status === "void") throw conflict("Cannot apply a payment to a void invoice.");
  if (p.amountCents <= 0) throw badRequest("Payment amount must be positive.");
  const balance = balanceOf(inv);
  const applied = Math.min(balance, p.amountCents);

  const [payment] = await db
    .insert(payments)
    .values({
      orgId: p.orgId,
      locationId: inv.locationId,
      customerId: inv.customerId,
      amountCents: p.amountCents,
      method: p.method,
      status: "succeeded",
      provider: p.provider,
      providerRef: p.providerRef,
      idempotencyKey: p.idempotencyKey,
      feeCents: p.feeCents ?? 0,
      reference: p.reference ?? null,
      notes: p.notes ?? (p.amountCents > balance ? `Overpayment of ${p.amountCents - balance} cents held as customer credit.` : null),
      recordedBy: p.recordedBy ?? null,
    })
    .returning();
  if (applied > 0) await db.insert(paymentAllocations).values({ paymentId: payment.id, invoiceId: inv.id, amountCents: applied });
  const [updated] = await db
    .update(invoices)
    .set({ paidCents: inv.paidCents + applied, updatedAt: new Date() })
    .where(eq(invoices.id, inv.id))
    .returning();
  const status = statusFor(updated);
  await db.update(invoices).set({ status }).where(eq(invoices.id, inv.id));
  await db.update(checkoutSessions).set({ status: "complete" }).where(and(eq(checkoutSessions.invoiceId, inv.id), eq(checkoutSessions.status, "open"), p.providerRef ? sql`true` : sql`false`));

  await logActivity(db, { orgId: p.orgId, type: "payment.received", summary: `Payment received on ${inv.number} (${p.method}/${p.provider})`, customerId: inv.customerId, jobId: inv.jobId, userId: p.recordedBy, meta: { amountCents: p.amountCents } });
  await emitEvent(db, { orgId: p.orgId, type: "payment.received", entityType: "payment", entityId: payment.id, payload: { paymentId: payment.id, invoiceId: inv.id, customerId: inv.customerId, jobId: inv.jobId, amountCents: p.amountCents, invoiceKind: inv.kind } });

  if (status === "paid") {
    if (inv.kind === "deposit") {
      await confirmAfterDeposit(db, p.orgId, inv.id);
      await emitEvent(db, { orgId: p.orgId, type: "deposit.paid", entityType: "invoice", entityId: inv.id, payload: { invoiceId: inv.id, customerId: inv.customerId, jobId: inv.jobId } });
    } else {
      await emitEvent(db, { orgId: p.orgId, type: "invoice.paid", entityType: "invoice", entityId: inv.id, payload: { invoiceId: inv.id, customerId: inv.customerId, jobId: inv.jobId } });
    }
  }
  return { payment, duplicate: false, status };
}

/** Stores the raw provider event once; returns false if it was already processed. */
export async function recordWebhookEvent(db: DbOrTx, provider: string, eventId: string, type: string, payload: Record<string, unknown>) {
  const inserted = await db.insert(webhookEvents).values({ provider, eventId, type, payload }).onConflictDoNothing().returning();
  if (inserted.length) return { fresh: true, id: inserted[0].id };
  const [existing] = await db.select().from(webhookEvents).where(and(eq(webhookEvents.provider, provider), eq(webhookEvents.eventId, eventId))).limit(1);
  return { fresh: existing?.status !== "processed", id: existing!.id };
}

export async function refundPayment(db: DbOrTx, actor: { orgId: string; userId: string }, paymentId: string, amountCents: number, reason: string) {
  const [pay] = await db.select().from(payments).where(and(eq(payments.id, paymentId), eq(payments.orgId, actor.orgId))).limit(1);
  if (!pay) throw notFound("Payment");
  const prior = await db.select().from(refunds).where(and(eq(refunds.paymentId, pay.id), eq(refunds.status, "succeeded")));
  const refundable = pay.amountCents - prior.reduce((s, r) => s + r.amountCents, 0);
  if (amountCents <= 0 || amountCents > refundable) throw badRequest(`Refund must be between $0.01 and the refundable amount.`);

  let status: "succeeded" | "pending" | "failed" = "succeeded";
  let providerRef: string | null = null;
  if (pay.provider === "stripe") {
    if (paymentProvider() !== "stripe" || !pay.providerRef) throw conflict("Stripe is not configured; refund in the Stripe dashboard and record it here.");
    const r = await refundStripe(pay.providerRef, amountCents, `refund:${pay.id}:${prior.length + 1}`);
    providerRef = r.id;
    status = r.status === "succeeded" ? "succeeded" : r.status === "failed" ? "failed" : "pending";
  }
  const [alloc] = await db.select().from(paymentAllocations).where(eq(paymentAllocations.paymentId, pay.id)).limit(1);
  const [refund] = await db.insert(refunds).values({ orgId: actor.orgId, paymentId: pay.id, invoiceId: alloc?.invoiceId ?? null, amountCents, reason, status, providerRef, createdBy: actor.userId }).returning();
  if (status === "succeeded") {
    const fully = amountCents === refundable;
    await db.update(payments).set({ status: fully && prior.length === 0 ? "refunded" : "partially_refunded" }).where(eq(payments.id, pay.id));
    if (alloc) {
      const inv = await getInvoiceRow(db, actor.orgId, alloc.invoiceId);
      const [upd] = await db
        .update(invoices)
        .set({ paidCents: Math.max(0, inv.paidCents - amountCents), refundedCents: inv.refundedCents + amountCents, updatedAt: new Date() })
        .where(eq(invoices.id, inv.id))
        .returning();
      await db.update(invoices).set({ status: statusFor(upd) }).where(eq(invoices.id, inv.id));
    }
  }
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "payment.refund", entityType: "payment", entityId: pay.id, summary: `Refund of ${amountCents} cents (${status})`, reason });
  return refund;
}

export async function voidInvoice(db: DbOrTx, actor: { orgId: string; userId: string }, invoiceId: string, reason: string) {
  const inv = await getInvoiceRow(db, actor.orgId, invoiceId);
  if (inv.paidCents > 0) throw conflict("Refund or reallocate payments before voiding this invoice.");
  if (inv.status === "void") return inv;
  const [upd] = await db.update(invoices).set({ status: "void", voidedAt: new Date(), voidReason: reason, updatedAt: new Date() }).where(eq(invoices.id, inv.id)).returning();
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "invoice.void", entityType: "invoice", entityId: inv.id, summary: `Invoice ${inv.number} voided`, reason });
  return upd;
}

export async function issueCreditNote(db: DbOrTx, actor: { orgId: string; userId: string }, invoiceId: string, amountCents: number, reason: string) {
  const inv = await getInvoiceRow(db, actor.orgId, invoiceId);
  if (amountCents <= 0 || amountCents > balanceOf(inv)) throw badRequest("Credit must be positive and no more than the balance.");
  const [cn] = await db.insert(creditNotes).values({ orgId: actor.orgId, number: await nextNumber(db, actor.orgId, "credit_note"), invoiceId: inv.id, customerId: inv.customerId, amountCents, reason, createdBy: actor.userId }).returning();
  const [upd] = await db.update(invoices).set({ creditedCents: inv.creditedCents + amountCents, updatedAt: new Date() }).where(eq(invoices.id, inv.id)).returning();
  await db.update(invoices).set({ status: statusFor(upd) }).where(eq(invoices.id, inv.id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "invoice.credit", entityType: "invoice", entityId: inv.id, summary: `Credit note ${cn.number}`, reason });
  return cn;
}

export async function invoiceWithItems(db: DbOrTx, orgId: string, id: string) {
  const inv = await getInvoiceRow(db, orgId, id);
  const items = await db.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, id)).orderBy(asc(invoiceItems.position));
  const allocs = await db
    .select({ alloc: paymentAllocations, payment: payments })
    .from(paymentAllocations)
    .innerJoin(payments, eq(payments.id, paymentAllocations.paymentId))
    .where(eq(paymentAllocations.invoiceId, id))
    .orderBy(desc(payments.receivedAt));
  const credits = await db.select().from(creditNotes).where(eq(creditNotes.invoiceId, id));
  const [customer] = await db.select().from(customers).where(eq(customers.id, inv.customerId)).limit(1);
  return { invoice: inv, items, payments: allocs, credits, customer: customer!, balanceCents: balanceOf(inv) };
}
