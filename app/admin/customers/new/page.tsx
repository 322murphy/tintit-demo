import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { requireStaff } from "@/lib/auth/session";
import { getLocations } from "@/lib/services/core";
import { Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { CustomerForm } from "../customer-form";

export const metadata = { title: "New customer" };

export default async function NewCustomerPage() {
  const ctx = await requireStaff("customers.create");
  const db = await getDb();
  const locations = await getLocations(db, ctx.orgId, { activeOnly: true, ids: ctx.locationIds });
  const staff = await db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.orgId, ctx.orgId), eq(users.kind, "staff"), eq(users.isActive, true)));
  return (
    <>
      <PageHeader title="New customer" breadcrumbs={[{ label: "Customers", href: "/admin/customers" }, { label: "New" }]} />
      <Card className="max-w-3xl">
        <CardBody>
          <CustomerForm locations={locations} staff={staff} />
        </CardBody>
      </Card>
    </>
  );
}
