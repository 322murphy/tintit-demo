"use server";

import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  appointments,
  invoices,
  invoiceItems,
  jobChecklistEvents,
  jobChecklistItems,
  jobs,
  payments,
  quoteItems,
  warranties,
} from "@/lib/db/schema";
import { emitDomainEvent } from "@/lib/events/emit";
import { getSessionUser } from "@/lib/auth/session";
import { nextNumber } from "@/lib/numbers";
import { getCompanySettings } from "@/lib/settings";

export async function completeChecklistItem(jobId: string, key: string) {
  const db = await getDb();
  const user = await getSessionUser();
  const [item] = await db
    .select()
    .from(jobChecklistItems)
    .where(and(eq(jobChecklistItems.jobId, jobId), eq(jobChecklistItems.key, key)))
    .limit(1);
  if (!item) throw new Error("Checklist item not found");
  await db
    .update(jobChecklistItems)
    .set({ completedAt: new Date(), completedById: user?.id })
    .where(eq(jobChecklistItems.id, item.id));
  await db.insert(jobChecklistEvents).values({
    jobId,
    itemId: item.id,
    action: `completed:${key}`,
    profileId: user?.id,
  });
}

export async function startJob(jobId: string) {
  const db = await getDb();
  const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
  if (!job) throw new Error("Job not found");
  await db
    .update(jobs)
    .set({ status: "in_progress", startedAt: new Date(), updatedAt: new Date() })
    .where(eq(jobs.id, jobId));
  if (job.appointmentId) {
    await db
      .update(appointments)
      .set({ status: "in_progress", updatedAt: new Date() })
      .where(eq(appointments.id, job.appointmentId));
  }
  await completeChecklistItem(jobId, "installation_started");
  await emitDomainEvent("job.started", {
    jobId,
    leadId: job.leadId,
    customerId: job.customerId,
    appointmentId: job.appointmentId,
  });
}

export async function requestQc(jobId: string) {
  const db = await getDb();
  const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
  if (!job) throw new Error("Job not found");
  await completeChecklistItem(jobId, "installation_complete");
  await db.update(jobs).set({ status: "qc", updatedAt: new Date() }).where(eq(jobs.id, jobId));
  await emitDomainEvent("job.status_changed", {
    jobId,
    leadId: job.leadId,
    customerId: job.customerId,
    status: "qc",
  });
}

export async function completeQc(jobId: string) {
  const user = await getSessionUser();
  const db = await getDb();
  const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
  if (!job) throw new Error("Job not found");
  await completeChecklistItem(jobId, "quality_control");
  await db
    .update(jobs)
    .set({
      status: "ready",
      qcAt: new Date(),
      readyAt: new Date(),
      updatedAt: new Date(),
      qcById: user ? (await employeeIdForProfile(user.id)) : null,
    })
    .where(eq(jobs.id, jobId));
  await completeChecklistItem(jobId, "customer_notified");
  await emitDomainEvent("job.ready", {
    jobId,
    leadId: job.leadId,
    customerId: job.customerId,
    balanceCents: job.balanceCents,
    vehicle: job.number,
  });
}

async function employeeIdForProfile(profileId: string) {
  const db = await getDb();
  const { employees } = await import("@/lib/db/schema");
  const [row] = await db.select().from(employees).where(eq(employees.profileId, profileId)).limit(1);
  return row?.id ?? null;
}

export async function checkInVehicle(input: {
  jobId: string;
  mileage?: number;
  fuel?: string;
  condition?: string;
  damage?: Record<string, unknown>;
  notes?: string;
  acknowledged?: boolean;
}) {
  const db = await getDb();
  const [job] = await db.select().from(jobs).where(eq(jobs.id, input.jobId)).limit(1);
  if (!job) throw new Error("Job not found");
  await db
    .update(jobs)
    .set({
      status: "checked_in",
      checkInMileage: input.mileage,
      checkInFuel: input.fuel,
      checkInCondition: input.condition,
      checkInDamage: input.damage,
      checkInNotes: input.notes,
      customerAcknowledgedAt: input.acknowledged ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(eq(jobs.id, job.id));
  if (job.appointmentId) {
    await db
      .update(appointments)
      .set({ status: "checked_in", updatedAt: new Date() })
      .where(eq(appointments.id, job.appointmentId));
  }
  await completeChecklistItem(job.id, "checked_in");
  if (input.damage) await completeChecklistItem(job.id, "damage_documented");
  await emitDomainEvent("customer.checked_in", {
    jobId: job.id,
    leadId: job.leadId,
    customerId: job.customerId,
    appointmentId: job.appointmentId,
  });
}

export async function completeJob(jobId: string) {
  const db = await getDb();
  const company = await getCompanySettings();
  const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
  if (!job) throw new Error("Job not found");
  await completeChecklistItem(jobId, "pickup_complete");
  await db
    .update(jobs)
    .set({ status: "completed", completedAt: new Date(), updatedAt: new Date() })
    .where(eq(jobs.id, jobId));
  if (job.appointmentId) {
    await db
      .update(appointments)
      .set({ status: "completed", updatedAt: new Date() })
      .where(eq(appointments.id, job.appointmentId));
  }

  const invoice = await ensureInvoiceForJob(job.id);
  let warrantyId: string | null = null;
  if (company.warrantyEnabled) {
    const [existing] = await db.select().from(warranties).where(eq(warranties.jobId, job.id)).limit(1);
    if (!existing) {
      const number = await nextNumber("warranties", "W");
      const [w] = await db
        .insert(warranties)
        .values({
          number,
          customerId: job.customerId,
          vehicleId: job.vehicleId,
          jobId: job.id,
          filmManufacturer: job.filmManufacturer,
          filmSeries: job.filmSeries,
          shade: job.shade,
          coverage: job.coverage,
          installerEmployeeId: job.installerEmployeeId,
          installDate: new Date().toISOString().slice(0, 10),
        })
        .returning();
      warrantyId = w.id;
      await emitDomainEvent("warranty.generated", {
        warrantyId: w.id,
        jobId: job.id,
        customerId: job.customerId,
      });
    } else {
      warrantyId = existing.id;
    }
  }

  await emitDomainEvent("job.completed", {
    jobId,
    leadId: job.leadId,
    customerId: job.customerId,
    invoiceId: invoice.id,
    warrantyId,
  });
  return { invoiceId: invoice.id, warrantyId };
}

export async function ensureInvoiceForJob(jobId: string) {
  const db = await getDb();
  const [existing] = await db.select().from(invoices).where(eq(invoices.jobId, jobId)).limit(1);
  if (existing) return existing;
  const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
  if (!job) throw new Error("Job not found");
  const paid = (
    await db.select().from(payments).where(eq(payments.jobId, jobId))
  )
    .filter((p) => p.status === "succeeded" || p.status === "manual")
    .reduce((s, p) => s + p.amountCents, 0);

  const number = await nextNumber("invoices", "INV");
  const [invoice] = await db
    .insert(invoices)
    .values({
      number,
      customerId: job.customerId,
      vehicleId: job.vehicleId,
      jobId: job.id,
      quoteId: job.quoteId,
      status: paid >= job.priceCents ? "paid" : paid > 0 ? "partial" : "sent",
      subtotalCents: job.priceCents,
      totalCents: job.priceCents,
      amountPaidCents: paid,
      balanceCents: Math.max(job.priceCents - paid, 0),
      sentAt: new Date(),
      paidAt: paid >= job.priceCents ? new Date() : null,
    })
    .returning();

  if (job.quoteId) {
    const items = await db.select().from(quoteItems).where(eq(quoteItems.quoteId, job.quoteId));
    if (items.length) {
      await db.insert(invoiceItems).values(
        items.map((item, i) => ({
          invoiceId: invoice.id,
          label: item.label,
          quantity: item.quantity,
          unitPriceCents: item.unitPriceCents,
          totalCents: item.totalCents,
          sortOrder: i,
        })),
      );
    }
  } else {
    await db.insert(invoiceItems).values({
      invoiceId: invoice.id,
      label: "Window tint",
      quantity: 1,
      unitPriceCents: job.priceCents,
      totalCents: job.priceCents,
    });
  }

  await emitDomainEvent("invoice.created", {
    invoiceId: invoice.id,
    jobId,
    customerId: job.customerId,
    leadId: job.leadId,
  });
  return invoice;
}
