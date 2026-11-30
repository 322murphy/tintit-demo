"use server";

import { revalidatePath } from "next/cache";
import { and, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { customers, invoices, jobs, locations, payments } from "@/lib/db/schema";
import { staffAction, canAccessLocation } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { audit, logActivity } from "@/lib/services/core";
import { applyVerifiedPayment, balanceOf, createFinalInvoiceForJob, createInvoice, getInvoiceRow, invoicePayLink, issueCreditNote, refundPayment, statusFor, voidInvoice } from "@/lib/services/billing";
import { sendToCustomer } from "@/lib/services/messaging";
import { getSetting } from "@/lib/settings";
import { kickJobs } from "@/lib/jobs-runner";
import { formatCents } from "@/lib/money";
import { customerName } from "@/lib/utils";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";

const lineSchema = z.object({
  description: z.string().trim().min(1, "Description is required").max(300),
  quantity: z.coerce.number().positive("Quantity must be positive").max(100000),
  unitPriceCents: z.coerce.number().int().min(-10_000_000).max(10_000_000),
  taxable: z.boolean(),
});

const createSchema = z.object({
  customerId: zf.uuid(),
  jobId: zf.optUuid(),
  locationId: zf.optUuid(),
  discount: zf.money(),
  dueInDays: zf.int(0, 365),
  poNumber: zf.optStr(60),
  notes: zf.optStr(2000),
  linesJson: z.string().min(2),
  mode: z.enum(["issue", "draft"]),
});

export async function createInvoiceAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(createSchema, form, async (input) => {
    const ctx = await staffAction("invoices.create");
    let parsedLines: unknown;
    try {
      parsedLines = JSON.parse(input.linesJson);
    } catch {
      throw badRequest("Line items could not be read.");
    }
    const lines = z.array(lineSchema).min(1, "Add at least one line.").max(100).safeParse(parsedLines);
    if (!lines.success) throw badRequest(lines.error.issues[0]?.message ?? "Check the line items.", { lines: lines.error.issues[0]?.message ?? "Invalid line items" });
    if (!canAccessLocation(ctx, input.locationId)) throw forbidden();
    const db = await getDb();
    const [cust] = await db.select().from(customers).where(and(eq(customers.id, input.customerId), eq(customers.orgId, ctx.orgId), isNull(customers.deletedAt))).limit(1);
    if (!cust) throw badRequest("Choose a customer.", { customerId: "Choose a customer" });
    let job: typeof jobs.$inferSelect | undefined;
    if (input.jobId) {
      [job] = await db.select().from(jobs).where(and(eq(jobs.id, input.jobId), eq(jobs.orgId, ctx.orgId))).limit(1);
      if (!job || job.customerId !== cust.id) throw badRequest("That job does not belong to this customer.", { jobId: "Job/customer mismatch" });
    }
    const locationId = input.locationId ?? job?.locationId ?? cust.locationId ?? null;
    const [loc] = locationId ? await db.select().from(locations).where(and(eq(locations.id, locationId), eq(locations.orgId, ctx.orgId))).limit(1) : [];
    const inv = await db.transaction(async (tx) => {
      const created = await createInvoice(tx, { orgId: ctx.orgId, userId: ctx.userId }, {
        customerId: cust.id,
        locationId: loc?.id ?? null,
        jobId: job?.id ?? null,
        fleetAccountId: cust.fleetAccountId,
        kind: "standard",
        lines: lines.data,
        taxRateBps: loc?.taxRateBps ?? 0,
        discountCents: input.discount,
        dueInDays: input.dueInDays,
        poNumber: input.poNumber,
        notes: input.notes,
        issue: input.mode === "issue",
      });
      await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: "invoice.create", entityType: "invoice", entityId: created.id, summary: `Invoice ${created.number} created (${input.mode === "issue" ? "issued" : "draft"}) for ${formatCents(created.totalCents)}` });
      return created;
    });
    revalidatePath("/admin/invoices");
    return { message: `Invoice ${inv.number} ${input.mode === "issue" ? "issued" : "saved as draft"}.`, data: { id: inv.id } };
  });
}

/** Typeahead for the invoice form. */
export async function searchCustomersAction(q: string) {
  const ctx = await staffAction("invoices.create");
  const term = q.trim().slice(0, 80);
  if (term.length < 2) return [];
  const db = await getDb();
  const like = `%${term}%`;
  const rows = await db
    .select({ id: customers.id, firstName: customers.firstName, lastName: customers.lastName, companyName: customers.companyName, email: customers.email, phone: customers.phone, locationId: customers.locationId })
    .from(customers)
    .where(
      and(
        eq(customers.orgId, ctx.orgId),
        isNull(customers.deletedAt),
        isNull(customers.mergedIntoId),
        or(ilike(customers.firstName, like), ilike(customers.lastName, like), ilike(customers.companyName, like), ilike(customers.email, like), ilike(customers.phone, like), sql`(${customers.firstName} || ' ' || ${customers.lastName}) ilike ${like}`),
      ),
    )
    .orderBy(desc(customers.createdAt))
    .limit(10);
  return rows.filter((r) => canAccessLocation(ctx, r.locationId)).map((r) => ({ id: r.id, name: customerName(r), detail: r.email ?? r.phone ?? "", locationId: r.locationId }));
}

export async function customerJobsAction(customerId: string) {
  const ctx = await staffAction("invoices.create");
  if (!/^[0-9a-f-]{36}$/i.test(customerId)) return [];
  const db = await getDb();
  const rows = await db.select({ id: jobs.id, number: jobs.number, title: jobs.title, status: jobs.status, locationId: jobs.locationId }).from(jobs).where(and(eq(jobs.orgId, ctx.orgId), eq(jobs.customerId, customerId))).orderBy(desc(jobs.createdAt)).limit(25);
  return rows.filter((j) => canAccessLocation(ctx, j.locationId));
}

async function loadInvoice(orgId: string, id: string, ctx: Awaited<ReturnType<typeof staffAction>>) {
  const db = await getDb();
  const inv = await getInvoiceRow(db, orgId, id);
  if (!canAccessLocation(ctx, inv.locationId)) throw forbidden();
  return { db, inv };
}

const paymentSchema = z.object({
  invoiceId: zf.uuid(),
  method: z.enum(["cash", "check", "terminal", "ach", "other"]),
  amount: zf.money(),
  reference: zf.optStr(120),
  notes: zf.optStr(1000),
  idempotencyKey: z.string().regex(/^manual:[0-9a-f-]{36}:[0-9a-f-]{36}$/, "Reload the page and try again."),
});

export async function recordPaymentAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(paymentSchema, form, async (input) => {
    const ctx = await staffAction("payments.create");
    if (!input.idempotencyKey.startsWith(`manual:${input.invoiceId}:`)) throw badRequest("Reload the page and try again.");
    const { db, inv } = await loadInvoice(ctx.orgId, input.invoiceId, ctx);
    if (inv.status === "draft") throw conflict("Issue this draft before recording payments.");
    if (inv.status === "void") throw conflict("This invoice is void.");
    if (input.amount <= 0) throw badRequest("Enter an amount greater than zero.", { amount: "Amount must be positive" });
    if (input.method === "check" && !input.reference) throw badRequest("Enter the check number.", { reference: "Check number required" });
    const result = await db.transaction(async (tx) => {
      const r = await applyVerifiedPayment(tx, {
        orgId: ctx.orgId,
        invoiceId: inv.id,
        amountCents: input.amount,
        provider: "manual",
        providerRef: null,
        idempotencyKey: input.idempotencyKey,
        method: input.method,
        reference: input.reference,
        notes: input.notes,
        recordedBy: ctx.userId,
      });
      if (!r.duplicate) await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: "payment.record", entityType: "payment", entityId: r.payment.id, summary: `${formatCents(input.amount)} ${input.method} recorded on ${inv.number}`, after: { method: input.method, reference: input.reference, amountCents: input.amount } });
      return r;
    });
    kickJobs();
    revalidatePath(`/admin/invoices/${inv.id}`);
    revalidatePath("/admin/invoices");
    revalidatePath("/admin/payments");
    if (result.duplicate) return { message: "This payment was already recorded (duplicate submission ignored)." };
    const over = input.amount > balanceOf(inv) ? ` ${formatCents(input.amount - balanceOf(inv))} over the balance was noted as customer credit.` : "";
    return { message: `Payment of ${formatCents(input.amount)} recorded.${over}` };
  });
}

export async function sendInvoiceAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ invoiceId: zf.uuid(), email: zf.bool(), sms: zf.bool(), message: zf.optStr(1000) }), form, async (input) => {
    const ctx = await staffAction("invoices.update");
    const { db, inv } = await loadInvoice(ctx.orgId, input.invoiceId, ctx);
    if (inv.status === "draft" || inv.status === "void") throw conflict("Only issued invoices can be sent.");
    const channels = [input.email ? "email" : null, input.sms ? "sms" : null].filter(Boolean) as ("email" | "sms")[];
    if (!channels.length) throw badRequest("Choose email and/or text message.");
    const [cust] = await db.select().from(customers).where(eq(customers.id, inv.customerId)).limit(1);
    const company = await getSetting(db, ctx.orgId, "company");
    const link = await invoicePayLink(db, ctx.orgId, inv.id, inv.customerId);
    const balance = balanceOf(inv);
    const greeting = `Hi ${cust?.firstName ?? "there"},`;
    const lines = [
      greeting,
      "",
      `Invoice ${inv.number} from ${company.name}: ${formatCents(inv.totalCents)} total, ${formatCents(balance)} due${inv.dueAt ? ` by ${inv.dueAt.toISOString().slice(0, 10)}` : ""}.`,
      input.message ?? "",
      `View and pay securely: ${link}`,
    ].filter((l, i) => l !== "" || i === 1);
    const results: string[] = [];
    let delivered = false;
    for (const channel of channels) {
      const body = channel === "sms" ? `${company.name}: invoice ${inv.number}, ${formatCents(balance)} due. Pay: ${link}` : lines.join("\n");
      const msg = await sendToCustomer(db, { orgId: ctx.orgId, customerId: inv.customerId, channel, category: "transactional", subject: `Invoice ${inv.number} from ${company.name}`, body, templateKey: "invoice_send", userId: ctx.userId, jobId: inv.jobId });
      const ok = ["sent", "delivered", "queued"].includes(msg.status);
      delivered ||= ok;
      results.push(`${channel === "email" ? "Email" : "SMS"}: ${msg.status.replace(/_/g, " ")}${msg.error ? ` — ${msg.error}` : ""}`);
    }
    if (delivered) {
      await db.update(invoices).set({ sentAt: new Date(), status: inv.status === "unpaid" ? "sent" : inv.status, updatedAt: new Date() }).where(eq(invoices.id, inv.id));
    }
    await logActivity(db, { orgId: ctx.orgId, type: "invoice.sent", summary: `Invoice ${inv.number} send attempted (${results.join("; ")})`, customerId: inv.customerId, jobId: inv.jobId, userId: ctx.userId });
    revalidatePath(`/admin/invoices/${inv.id}`);
    return delivered ? { message: results.join(" · ") } : { ok: false, error: `Not delivered. ${results.join(" · ")}`, data: { link } };
  });
}

export async function payLinkAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ invoiceId: zf.uuid() }), form, async ({ invoiceId }) => {
    const ctx = await staffAction("invoices.view");
    const { db, inv } = await loadInvoice(ctx.orgId, invoiceId, ctx);
    if (inv.status === "draft" || inv.status === "void") throw conflict("Drafts and void invoices have no pay link.");
    const link = await invoicePayLink(db, ctx.orgId, inv.id, inv.customerId);
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "invoice.pay_link", entityType: "invoice", entityId: inv.id, summary: `Pay link generated for ${inv.number}` });
    return { message: "Pay link ready (valid 60 days).", data: { link } };
  });
}

export async function refundAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ paymentId: zf.uuid(), invoiceId: zf.uuid(), amount: zf.money(), reason: zf.req("Reason", 500) }), form, async (input) => {
    const ctx = await staffAction("payments.approve");
    const { db } = await loadInvoice(ctx.orgId, input.invoiceId, ctx);
    const [pay] = await db.select().from(payments).where(and(eq(payments.id, input.paymentId), eq(payments.orgId, ctx.orgId))).limit(1);
    if (!pay) throw notFound("Payment");
    if (input.amount <= 0) throw badRequest("Enter the refund amount.", { amount: "Amount must be positive" });
    const refund = await db.transaction(async (tx) => refundPayment(tx, { orgId: ctx.orgId, userId: ctx.userId }, pay.id, input.amount, input.reason));
    revalidatePath(`/admin/invoices/${input.invoiceId}`);
    revalidatePath("/admin/payments");
    if (refund.status === "failed") return { ok: false, error: "The payment provider rejected the refund. Nothing was changed on the invoice." };
    return { message: refund.status === "pending" ? `Refund of ${formatCents(input.amount)} submitted to Stripe — pending confirmation.` : `Refund of ${formatCents(input.amount)} recorded.${pay.provider === "manual" ? " Return the money to the customer by the original method (cash/check/terminal)." : ""}` };
  });
}

export async function creditNoteAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ invoiceId: zf.uuid(), amount: zf.money(), reason: zf.req("Reason", 500) }), form, async (input) => {
    const ctx = await staffAction("invoices.update");
    const { db, inv } = await loadInvoice(ctx.orgId, input.invoiceId, ctx);
    if (inv.status === "draft") throw conflict("Issue the invoice before crediting it.");
    const cn = await db.transaction(async (tx) => issueCreditNote(tx, { orgId: ctx.orgId, userId: ctx.userId }, inv.id, input.amount, input.reason));
    await logActivity(db, { orgId: ctx.orgId, type: "invoice.credit", summary: `Credit note ${cn.number} (${formatCents(cn.amountCents)}) on ${inv.number}`, customerId: inv.customerId, jobId: inv.jobId, userId: ctx.userId });
    revalidatePath(`/admin/invoices/${inv.id}`);
    return { message: `Credit note ${cn.number} issued.` };
  });
}

export async function voidInvoiceAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ invoiceId: zf.uuid(), reason: zf.req("Reason", 500) }), form, async (input) => {
    const ctx = await staffAction("invoices.delete");
    const { db, inv } = await loadInvoice(ctx.orgId, input.invoiceId, ctx);
    if (inv.paidCents > 0) throw conflict("This invoice has payments. Refund them first, then void.");
    await db.transaction(async (tx) => voidInvoice(tx, { orgId: ctx.orgId, userId: ctx.userId }, inv.id, input.reason));
    await logActivity(db, { orgId: ctx.orgId, type: "invoice.void", summary: `Invoice ${inv.number} voided: ${input.reason}`, customerId: inv.customerId, jobId: inv.jobId, userId: ctx.userId });
    revalidatePath(`/admin/invoices/${inv.id}`);
    revalidatePath("/admin/invoices");
    return { message: "Invoice voided." };
  });
}

export async function issueDraftAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ invoiceId: zf.uuid(), dueInDays: zf.int(0, 365) }), form, async (input) => {
    const ctx = await staffAction("invoices.update");
    const { db, inv } = await loadInvoice(ctx.orgId, input.invoiceId, ctx);
    if (inv.status !== "draft") throw conflict("Only drafts can be issued.");
    const now = new Date();
    await db.transaction(async (tx) => {
      const [upd] = await tx.update(invoices).set({ status: "unpaid", issuedAt: now, dueAt: new Date(now.getTime() + input.dueInDays * 86400_000), updatedAt: now }).where(eq(invoices.id, inv.id)).returning();
      await tx.update(invoices).set({ status: statusFor(upd) }).where(eq(invoices.id, inv.id));
      await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: "invoice.issue", entityType: "invoice", entityId: inv.id, summary: `Draft ${inv.number} issued` });
    });
    revalidatePath(`/admin/invoices/${inv.id}`);
    revalidatePath("/admin/invoices");
    return { message: `Invoice ${inv.number} issued.` };
  });
}

export async function createFinalInvoiceAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ jobId: zf.uuid() }), form, async ({ jobId }) => {
    const ctx = await staffAction("invoices.create");
    const db = await getDb();
    const [job] = await db.select().from(jobs).where(and(eq(jobs.id, jobId), eq(jobs.orgId, ctx.orgId))).limit(1);
    if (!job) throw notFound("Job");
    if (!canAccessLocation(ctx, job.locationId)) throw forbidden();
    if (!["completed", "ready_for_pickup", "delivered", "closed"].includes(job.status)) throw conflict("Final invoices are created for completed jobs.");
    if (job.fleetAccountId) throw conflict("Fleet and dealer jobs are billed on a consolidated statement from the fleet account.");
    const inv = await db.transaction(async (tx) => {
      const created = await createFinalInvoiceForJob(tx, { orgId: ctx.orgId, userId: ctx.userId }, job.id);
      if (created) await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: "invoice.create_final", entityType: "invoice", entityId: created.id, summary: `Final invoice ${created.number} for ${job.number}` });
      return created;
    });
    if (!inv) throw conflict("No invoice was created for this job.");
    kickJobs();
    revalidatePath("/admin/invoices");
    return { message: `Final invoice ${inv.number} ready.`, data: { id: inv.id } };
  });
}
