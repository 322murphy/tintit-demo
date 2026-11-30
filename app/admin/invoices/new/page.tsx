import type { Metadata } from "next";
import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { customers, jobs } from "@/lib/db/schema";
import { requireStaff, canAccessLocation } from "@/lib/auth/session";
import { getLocations } from "@/lib/services/core";
import { Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { customerName } from "@/lib/utils";
import { InvoiceForm } from "./invoice-form";

export const metadata: Metadata = { title: "New invoice" };

export default async function NewInvoicePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireStaff("invoices.create");
  const sp = await searchParams;
  const db = await getDb();
  const locations = await getLocations(db, ctx.orgId, { activeOnly: true, ids: ctx.locationIds });
  const uuid = (v?: string) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined);
  let initialCustomer: { id: string; name: string; detail: string; locationId: string | null } | null = null;
  let initialJobId: string | null = null;
  const jobId = uuid(sp.jobId);
  const customerId = uuid(sp.customerId);
  if (jobId) {
    const [j] = await db.select().from(jobs).where(and(eq(jobs.id, jobId), eq(jobs.orgId, ctx.orgId))).limit(1);
    if (j && canAccessLocation(ctx, j.locationId)) initialJobId = j.id;
    if (j && !customerId) {
      const [c] = await db.select().from(customers).where(eq(customers.id, j.customerId)).limit(1);
      if (c) initialCustomer = { id: c.id, name: customerName(c), detail: c.email ?? c.phone ?? "", locationId: c.locationId };
    }
  }
  if (customerId) {
    const [c] = await db.select().from(customers).where(and(eq(customers.id, customerId), eq(customers.orgId, ctx.orgId), isNull(customers.deletedAt))).limit(1);
    if (c && canAccessLocation(ctx, c.locationId)) initialCustomer = { id: c.id, name: customerName(c), detail: c.email ?? c.phone ?? "", locationId: c.locationId };
  }

  return (
    <>
      <PageHeader title="New invoice" description="For one-off work, products or adjustments. Job invoices are created automatically when a job is completed." breadcrumbs={[{ label: "Invoices", href: "/admin/invoices" }, { label: "New" }]} />
      <Card className="max-w-4xl">
        <CardBody>
          <InvoiceForm locations={locations.map((l) => ({ id: l.id, name: l.name, taxRateBps: l.taxRateBps }))} initialCustomer={initialCustomer} initialJobId={initialJobId} />
        </CardBody>
      </Card>
    </>
  );
}
