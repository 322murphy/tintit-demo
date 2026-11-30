import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { customers } from "@/lib/db/schema";
import { requireStaff } from "@/lib/auth/session";
import { activeLocationId } from "@/lib/auth/location";
import { getLocations } from "@/lib/services/core";
import { baysAt, techniciansAt } from "@/lib/services/calendar";
import { customerAssetsAction } from "@/components/ops/actions";
import { Card, CardBody, EmptyState, PageHeader, strParam } from "@/components/ui/primitives";
import { zonedDateKey } from "@/lib/dates";
import { customerName } from "@/lib/utils";
import { AppointmentForm } from "./appointment-form";

export const metadata: Metadata = { title: "New appointment" };

export default async function NewAppointmentPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("calendar.create");
  const params = await searchParams;
  const db = await getDb();
  const locs = await getLocations(db, ctx.orgId, { activeOnly: true, ids: ctx.locationIds });
  if (!locs.length) return <EmptyState title="No locations available" description="You are not assigned to an active location." />;

  const customerId = strParam(params.customerId);
  const [cust] = customerId ? await db.select().from(customers).where(and(eq(customers.id, customerId), eq(customers.orgId, ctx.orgId))).limit(1) : [];
  const assets = cust ? await customerAssetsAction(cust.id) : null;
  const jobId = strParam(params.jobId);
  const job = assets?.openJobs.find((j) => j.id === jobId) ?? null;
  const active = await activeLocationId(ctx);
  const loc = locs.find((l) => l.id === job?.locationId) ?? locs.find((l) => l.id === strParam(params.locationId)) ?? locs.find((l) => l.id === active) ?? locs[0];
  const resources = await Promise.all(
    locs.map(async (l) => ({
      id: l.id,
      name: l.name,
      timezone: l.timezone,
      slotIntervalMin: l.bookingRules.slotIntervalMin,
      bays: (await baysAt(db, ctx.orgId, l.id)).map((b) => ({ id: b.id, name: b.name })),
      techs: (await techniciansAt(db, ctx.orgId, l.id)).map((t) => ({ id: t.id, name: t.name })),
    })),
  );
  const kindParam = strParam(params.kind);
  const dateParam = strParam(params.date);

  return (
    <>
      <PageHeader
        title="New appointment"
        description="Book installs, consultations, site and warranty inspections. Staff bookings are confirmed immediately with no deposit."
        breadcrumbs={[{ label: "Calendar", href: "/admin/calendar" }, { label: "New appointment" }]}
      />
      <Card className="max-w-4xl">
        <CardBody>
          <AppointmentForm
            locations={resources}
            initial={{
              customer: cust ? { id: cust.id, label: customerName(cust) } : null,
              assets,
              locationId: loc.id,
              date: dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : zonedDateKey(new Date(), loc.timezone),
              kind: ["install", "consultation", "site_inspection", "warranty_inspection", "mobile_install"].includes(kindParam ?? "") ? kindParam! : "install",
              jobId: job?.id ?? null,
              vehicleId: job?.vehicleId ?? null,
              propertyId: strParam(params.propertyId) ?? job?.propertyId ?? null,
              durationMin: job?.durationMin ?? (kindParam === "warranty_inspection" || kindParam === "consultation" ? 30 : 120),
            }}
          />
        </CardBody>
      </Card>
    </>
  );
}
