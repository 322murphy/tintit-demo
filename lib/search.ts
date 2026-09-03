import { ilike, or, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  appointments,
  customers,
  invoices,
  jobs,
  quotes,
  vehicles,
  warranties,
} from "@/lib/db/schema";

export type SearchHit = {
  type: string;
  id: string;
  href: string;
  title: string;
  subtitle: string;
};

export async function globalSearch(query: string, limit = 20): Promise<SearchHit[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const db = await getDb();
  const like = `%${q}%`;
  const hits: SearchHit[] = [];

  const customerRows = await db
    .select()
    .from(customers)
    .where(
      or(
        ilike(customers.firstName, like),
        ilike(customers.lastName, like),
        ilike(customers.phone, like),
        ilike(customers.email, like),
        sql`concat(${customers.firstName}, ' ', ${customers.lastName}) ilike ${like}`,
      ),
    )
    .limit(limit);
  for (const c of customerRows) {
    hits.push({
      type: "customer",
      id: c.id,
      href: `/app/customers/${c.id}`,
      title: `${c.firstName} ${c.lastName}`.trim(),
      subtitle: c.phone || c.email || "",
    });
  }

  const vehicleRows = await db
    .select()
    .from(vehicles)
    .where(
      or(ilike(vehicles.vin, like), ilike(vehicles.licensePlate, like), ilike(vehicles.make, like), ilike(vehicles.model, like)),
    )
    .limit(limit);
  for (const v of vehicleRows) {
    hits.push({
      type: "vehicle",
      id: v.id,
      href: `/app/customers/${v.customerId}`,
      title: [v.year, v.make, v.model].filter(Boolean).join(" "),
      subtitle: v.licensePlate || v.vin || "",
    });
  }

  const quoteRows = await db.select().from(quotes).where(ilike(quotes.number, like)).limit(8);
  for (const row of quoteRows) {
    hits.push({ type: "quote", id: row.id, href: `/app/quotes/${row.id}`, title: row.number, subtitle: "Quote" });
  }
  const jobRows = await db.select().from(jobs).where(ilike(jobs.number, like)).limit(8);
  for (const row of jobRows) {
    hits.push({ type: "job", id: row.id, href: `/app/jobs/${row.id}`, title: row.number, subtitle: "Job" });
  }
  const invRows = await db.select().from(invoices).where(ilike(invoices.number, like)).limit(8);
  for (const row of invRows) {
    hits.push({ type: "invoice", id: row.id, href: `/app/invoices/${row.id}`, title: row.number, subtitle: "Invoice" });
  }
  const apptRows = await db.select().from(appointments).where(ilike(appointments.number, like)).limit(8);
  for (const row of apptRows) {
    hits.push({
      type: "appointment",
      id: row.id,
      href: `/app/schedule?focus=${row.id}`,
      title: row.number,
      subtitle: "Appointment",
    });
  }
  const warRows = await db.select().from(warranties).where(ilike(warranties.number, like)).limit(8);
  for (const row of warRows) {
    hits.push({
      type: "warranty",
      id: row.id,
      href: `/app/customers/${row.customerId}`,
      title: row.number,
      subtitle: "Warranty",
    });
  }

  return hits.slice(0, limit);
}
