import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { requireStaff } from "@/lib/auth/session";
import { getLocations } from "@/lib/services/core";
import { Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { FleetForm } from "../fleet-form";

export const metadata: Metadata = { title: "New fleet account" };

export default async function NewFleetPage() {
  const ctx = await requireStaff("fleet.create");
  const db = await getDb();
  const locations = await getLocations(db, ctx.orgId, { activeOnly: true, ids: ctx.locationIds });
  return (
    <>
      <PageHeader title="New fleet / dealer account" description="Account pricing, consolidated billing and a partner portal for dealerships and fleets." breadcrumbs={[{ label: "Fleet accounts", href: "/admin/fleet" }, { label: "New" }]} />
      <Card className="max-w-3xl">
        <CardBody>
          <FleetForm locations={locations.map((l) => ({ id: l.id, name: l.name }))} />
        </CardBody>
      </Card>
    </>
  );
}
