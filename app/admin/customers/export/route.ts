import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { customers } from "@/lib/db/schema";
import { getCtx, can } from "@/lib/auth/session";
import { audit } from "@/lib/services/core";
import { toCsv } from "@/lib/utils";

export async function GET() {
  const ctx = await getCtx();
  if (!ctx || ctx.kind !== "staff" || !can(ctx, "customers.export")) return new Response("Forbidden", { status: 403 });
  const db = await getDb();
  const rows = await db.select().from(customers).where(and(eq(customers.orgId, ctx.orgId), isNull(customers.deletedAt))).orderBy(desc(customers.createdAt));
  const csv = toCsv(
    rows.map((c) => ({
      id: c.id,
      type: c.type,
      first_name: c.firstName,
      last_name: c.lastName,
      company: c.companyName,
      email: c.email,
      phone: c.phone,
      preferred_contact: c.preferredContact,
      lead_source: c.leadSource,
      tags: c.tags.join("|"),
      marketing_email_opt_in: c.marketingEmailOptIn,
      marketing_sms_opt_in: c.marketingSmsOptIn,
      sms_opted_out: c.smsOptedOut,
      city: c.billingAddress.city,
      state: c.billingAddress.state,
      created_at: c.createdAt,
    })),
  );
  await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "customers.export", entityType: "customer", summary: `Exported ${rows.length} customers` });
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="customers-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" } });
}
