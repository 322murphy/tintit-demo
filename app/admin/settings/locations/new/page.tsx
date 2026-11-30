import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { can } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { LocationForm } from "@/components/settings/location-forms";
import { requireSection } from "../../guard";

export const metadata: Metadata = { title: "New location" };

export default async function NewLocationPage() {
  const { ctx } = await requireSection("locations");
  if (!can(ctx, "settings.update") || ctx.locationIds !== null) redirect("/admin/forbidden");
  const db = await getDb();
  const tz = (await getSetting(db, ctx.orgId, "regional")).timezone;
  return (
    <>
      <PageHeader title="New location" breadcrumbs={[{ label: "Settings", href: "/admin/settings" }, { label: "Locations", href: "/admin/settings/locations" }, { label: "New" }]} />
      <Card>
        <CardBody>
          <LocationForm defaultTimezone={tz} />
        </CardBody>
      </Card>
    </>
  );
}
