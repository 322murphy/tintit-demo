"use server";

import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { customers, notes, vehicles } from "@/lib/db/schema";
import { requireStaff } from "@/lib/actions/auth";
import { assertCan } from "@/lib/auth/permissions";
import { findOrCreateCustomer } from "@/lib/customers/upsert";
import { logActivity } from "@/lib/activity";

export async function createCustomerAction(formData: FormData) {
  const user = await requireStaff();
  assertCan(user.role, "customers.write");
  const customer = await findOrCreateCustomer({
    firstName: String(formData.get("firstName") || "Unknown"),
    lastName: String(formData.get("lastName") || ""),
    phone: String(formData.get("phone") || "") || null,
    email: String(formData.get("email") || "") || null,
    source: String(formData.get("source") || "manual"),
  });
  await logActivity({
    type: "customer.created",
    summary: `Customer ${customer.firstName} ${customer.lastName}`,
    actorId: user.id,
    customerId: customer.id,
  });
  return customer;
}

export async function addVehicleAction(formData: FormData) {
  const user = await requireStaff();
  assertCan(user.role, "customers.write");
  const db = await getDb();
  const [vehicle] = await db
    .insert(vehicles)
    .values({
      customerId: String(formData.get("customerId")),
      year: formData.get("year") ? Number(formData.get("year")) : null,
      make: String(formData.get("make") || "") || null,
      model: String(formData.get("model") || "") || null,
      color: String(formData.get("color") || "") || null,
      vin: String(formData.get("vin") || "") || null,
      licensePlate: String(formData.get("licensePlate") || "") || null,
      mileage: formData.get("mileage") ? Number(formData.get("mileage")) : null,
    })
    .returning();
  await logActivity({
    type: "vehicle.added",
    summary: "Vehicle added",
    actorId: user.id,
    customerId: vehicle.customerId,
  });
  return vehicle;
}

export async function addNoteAction(formData: FormData) {
  const user = await requireStaff();
  const db = await getDb();
  await db.insert(notes).values({
    customerId: String(formData.get("customerId") || "") || null,
    jobId: String(formData.get("jobId") || "") || null,
    leadId: String(formData.get("leadId") || "") || null,
    body: String(formData.get("body") || ""),
    internal: true,
    createdById: user.id,
  });
}

export async function updateCustomerAction(formData: FormData) {
  const user = await requireStaff();
  assertCan(user.role, "customers.write");
  const db = await getDb();
  const id = String(formData.get("id"));
  await db
    .update(customers)
    .set({
      firstName: String(formData.get("firstName")),
      lastName: String(formData.get("lastName")),
      phone: String(formData.get("phone") || "") || null,
      email: String(formData.get("email") || "") || null,
      addressLine1: String(formData.get("addressLine1") || "") || null,
      city: String(formData.get("city") || "") || null,
      state: String(formData.get("state") || "") || null,
      postalCode: String(formData.get("postalCode") || "") || null,
      updatedAt: new Date(),
    })
    .where(eq(customers.id, id));
}
