import { eq, or } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { customers } from "@/lib/db/schema";
import { normalizePhone } from "@/lib/utils";

export async function findOrCreateCustomer(input: {
  firstName: string;
  lastName?: string;
  phone?: string | null;
  email?: string | null;
  source?: string;
}) {
  const db = await getDb();
  const phone = input.phone ? normalizePhone(input.phone) : null;
  const email = input.email?.toLowerCase().trim() || null;

  if (phone || email) {
    const filters = [];
    if (phone) filters.push(eq(customers.phone, phone));
    if (email) filters.push(eq(customers.email, email));
    const [existing] = await db
      .select()
      .from(customers)
      .where(or(...filters))
      .limit(1);
    if (existing) {
      const patch: Partial<typeof customers.$inferInsert> = { updatedAt: new Date() };
      if (!existing.phone && phone) patch.phone = phone;
      if (!existing.email && email) patch.email = email;
      if (input.firstName && existing.firstName === "Unknown") patch.firstName = input.firstName;
      await db.update(customers).set(patch).where(eq(customers.id, existing.id));
      return existing;
    }
  }

  const [created] = await db
    .insert(customers)
    .values({
      firstName: input.firstName || "Unknown",
      lastName: input.lastName ?? "",
      phone,
      email,
      source: input.source,
    })
    .returning();
  return created;
}
