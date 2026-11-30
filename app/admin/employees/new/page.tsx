import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { requireStaff } from "@/lib/auth/session";
import { getLocations } from "@/lib/services/core";
import { canGrantRole, staffRoles } from "@/lib/services/employees";
import { Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { NewEmployeeForm } from "../panels";

export const metadata: Metadata = { title: "Add employee" };

export default async function NewEmployeePage() {
  const ctx = await requireStaff("employees.create");
  const db = await getDb();
  const [roles, locations] = await Promise.all([staffRoles(db, ctx.orgId), getLocations(db, ctx.orgId, { activeOnly: true, ids: ctx.locationIds })]);
  return (
    <>
      <PageHeader title="Add employee" description="Creates a staff sign-in with a one-time temporary password." breadcrumbs={[{ label: "Employees", href: "/admin/employees" }, { label: "New" }]} />
      <Card className="max-w-3xl">
        <CardBody>
          <NewEmployeeForm roles={roles.map((r) => ({ key: r.key, name: r.name, description: r.description, allowed: canGrantRole(ctx, r) }))} locations={locations.map((l) => ({ id: l.id, name: l.name }))} />
        </CardBody>
      </Card>
    </>
  );
}
