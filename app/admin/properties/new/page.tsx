import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { customers } from "@/lib/db/schema";
import { requireStaff, canAccessLocation } from "@/lib/auth/session";
import { Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { customerName } from "@/lib/utils";
import { PropertyForm } from "../property-form";

export const metadata: Metadata = { title: "New property" };

export default async function NewPropertyPage({ searchParams }: { searchParams: Promise<{ customerId?: string }> }) {
  const ctx = await requireStaff("customers.update");
  const { customerId } = await searchParams;
  const db = await getDb();
  let customer = null;
  if (customerId && /^[0-9a-f-]{36}$/i.test(customerId)) {
    const [c] = await db.select().from(customers).where(and(eq(customers.id, customerId), eq(customers.orgId, ctx.orgId))).limit(1);
    if (c && canAccessLocation(ctx, c.locationId)) customer = { id: c.id, name: customerName(c), email: c.email, phone: c.phone, fleetAccountId: c.fleetAccountId, locationId: c.locationId };
  }
  return (
    <>
      <PageHeader
        title="New property"
        description="Homes and commercial sites for window film. Add window measurements after saving."
        breadcrumbs={[{ label: "Properties", href: "/admin/properties" }, ...(customer ? [{ label: customer.name, href: `/admin/customers/${customer.id}` }] : []), { label: "New" }]}
      />
      <Card className="max-w-3xl">
        <CardBody>
          <PropertyForm customer={customer} />
        </CardBody>
      </Card>
    </>
  );
}
