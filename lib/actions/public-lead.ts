"use server";

import { findOrCreateCustomer } from "@/lib/customers/upsert";
import { getDb } from "@/lib/db";
import { leads, pipelineStages } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { emitDomainEvent } from "@/lib/events/emit";
import { headers } from "next/headers";
import { rateLimit } from "@/lib/rate-limit";

export async function capturePublicLead(input: {
  firstName: string;
  lastName?: string;
  phone?: string;
  email?: string;
  source?: string;
  message?: string;
  landingPage?: string;
}) {
  const ip = (await headers()).get("x-forwarded-for") ?? "local";
  if (!rateLimit(`lead:${ip}`, 20, 60_000).ok) {
    throw new Error("Too many submissions. Try again shortly.");
  }
  const customer = await findOrCreateCustomer({
    firstName: input.firstName,
    lastName: input.lastName,
    phone: input.phone,
    email: input.email,
    source: input.source ?? "website",
  });
  const db = await getDb();
  const [stage] = await db.select().from(pipelineStages).where(eq(pipelineStages.slug, "new_lead")).limit(1);
  const [lead] = await db
    .insert(leads)
    .values({
      customerId: customer.id,
      firstName: customer.firstName,
      lastName: customer.lastName,
      phone: customer.phone,
      email: customer.email,
      source: input.source ?? "website",
      landingPage: input.landingPage,
      notes: input.message,
      pipelineStageId: stage?.id,
      status: "new",
    })
    .returning();
  await emitDomainEvent("lead.created", {
    leadId: lead.id,
    customerId: customer.id,
    phone: customer.phone,
    email: customer.email,
    firstName: customer.firstName,
  });
  return { customerId: customer.id, leadId: lead.id };
}
