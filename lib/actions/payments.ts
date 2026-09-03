"use server";

import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { invoices, jobs, payments } from "@/lib/db/schema";
import { createCheckoutSession } from "@/lib/integrations/stripe";
import { emitDomainEvent } from "@/lib/events/emit";
import { getSessionUser } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { assertCan } from "@/lib/auth/permissions";

export async function createPaymentLink(input: {
  jobId: string;
  kind: "deposit" | "balance" | "full";
  amountCents?: number;
}) {
  const db = await getDb();
  const [job] = await db.select().from(jobs).where(eq(jobs.id, input.jobId)).limit(1);
  if (!job) throw new Error("Job not found");
  const amount =
    input.amountCents ??
    (input.kind === "deposit" ? job.depositCents : input.kind === "full" ? job.priceCents : job.balanceCents);
  if (amount <= 0) throw new Error("Nothing to collect");

  const env = getEnv();
  const appUrl = env.NEXT_PUBLIC_APP_URL;
  const checkout = await createCheckoutSession({
    amountCents: amount,
    description: `${input.kind === "deposit" ? "Deposit" : "Balance"} for job ${job.number}`,
    successUrl: `${appUrl}/pay/success?jobId=${job.id}`,
    cancelUrl: `${appUrl}/pay/cancel?jobId=${job.id}`,
    metadata: {
      jobId: job.id,
      kind: input.kind,
      customerId: job.customerId ?? "",
    },
    customerEmail: undefined,
  });

  if (!checkout.ok) {
    await db.insert(payments).values({
      customerId: job.customerId,
      jobId: job.id,
      appointmentId: job.appointmentId,
      quoteId: job.quoteId,
      amountCents: amount,
      method: "stripe",
      status: "pending",
      kind: input.kind,
      notes: checkout.error,
    });
    return { ok: false as const, status: "not_configured" as const, error: checkout.error };
  }

  await db.insert(payments).values({
    customerId: job.customerId,
    jobId: job.id,
    appointmentId: job.appointmentId,
    quoteId: job.quoteId,
    amountCents: amount,
    method: "stripe",
    status: "pending",
    kind: input.kind,
    stripeCheckoutSessionId: checkout.id,
  });

  return { ok: true as const, url: checkout.url };
}

export async function recordManualPayment(input: {
  jobId: string;
  amountCents: number;
  method: "cash" | "card_terminal" | "check" | "other";
  kind: "deposit" | "balance" | "full";
  notes?: string;
}) {
  const user = await getSessionUser();
  if (!user) throw new Error("Unauthorized");
  assertCan(user.role, "payments.write");
  const db = await getDb();
  const [job] = await db.select().from(jobs).where(eq(jobs.id, input.jobId)).limit(1);
  if (!job) throw new Error("Job not found");
  const [payment] = await db
    .insert(payments)
    .values({
      customerId: job.customerId,
      jobId: job.id,
      appointmentId: job.appointmentId,
      quoteId: job.quoteId,
      amountCents: input.amountCents,
      method: input.method,
      status: "manual",
      kind: input.kind,
      receivedById: user.id,
      notes: input.notes,
    })
    .returning();
  await applyPaymentToJob(job.id);
  await emitDomainEvent("payment.received", {
    paymentId: payment.id,
    jobId: job.id,
    customerId: job.customerId,
    leadId: job.leadId,
    amountCents: input.amountCents,
    kind: input.kind,
  });
  if (input.kind === "deposit") {
    await emitDomainEvent("deposit.paid", {
      jobId: job.id,
      customerId: job.customerId,
      leadId: job.leadId,
      appointmentId: job.appointmentId,
    });
  }
  return payment;
}

export async function applyPaymentToJob(jobId: string) {
  const db = await getDb();
  const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
  if (!job) return;
  const rows = await db.select().from(payments).where(eq(payments.jobId, jobId));
  const paid = rows
    .filter((p) => p.status === "succeeded" || p.status === "manual")
    .reduce((s, p) => s + p.amountCents, 0);
  const balance = Math.max(job.priceCents - paid, 0);
  await db
    .update(jobs)
    .set({
      balanceCents: balance,
      updatedAt: new Date(),
    })
    .where(eq(jobs.id, jobId));

  const [invoice] = await db.select().from(invoices).where(eq(invoices.jobId, jobId)).limit(1);
  if (invoice) {
    await db
      .update(invoices)
      .set({
        amountPaidCents: paid,
        balanceCents: balance,
        status: balance === 0 ? "paid" : paid > 0 ? "partial" : invoice.status,
        paidAt: balance === 0 ? new Date() : invoice.paidAt,
        updatedAt: new Date(),
      })
      .where(eq(invoices.id, invoice.id));
  }
}

export async function applyStripePayment(sessionId: string, paymentIntentId?: string) {
  const db = await getDb();
  const [payment] = await db
    .select()
    .from(payments)
    .where(eq(payments.stripeCheckoutSessionId, sessionId))
    .limit(1);
  if (!payment) return;
  if (payment.status === "succeeded") return payment;
  await db
    .update(payments)
    .set({
      status: "succeeded",
      stripePaymentIntentId: paymentIntentId,
      updatedAt: new Date(),
    })
    .where(eq(payments.id, payment.id));
  if (payment.jobId) {
    await applyPaymentToJob(payment.jobId);
    const [job] = await db.select().from(jobs).where(eq(jobs.id, payment.jobId)).limit(1);
    await emitDomainEvent("payment.received", {
      paymentId: payment.id,
      jobId: payment.jobId,
      customerId: payment.customerId,
      amountCents: payment.amountCents,
      kind: payment.kind,
    });
    if (payment.kind === "deposit") {
      await emitDomainEvent("deposit.paid", {
        jobId: payment.jobId,
        customerId: payment.customerId,
        leadId: job?.leadId,
        appointmentId: job?.appointmentId,
      });
    }
  }
  return payment;
}
