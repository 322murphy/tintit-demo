import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { getLocations } from "@/lib/services/core";
import { Card, CardBody, CardHeader, DataTable, Badge, EmptyState } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { CancellationForm } from "@/components/settings/general-forms";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Booking" };

export default async function BookingSettingsPage() {
  const { ctx, section, canEdit } = await requireSection("booking");
  const db = await getDb();
  const policies = await getSetting(db, ctx.orgId, "policies");
  const locs = await getLocations(db, ctx.orgId, { ids: ctx.locationIds });
  return (
    <SectionHeader section={section} canEdit={canEdit}>
      <div className="space-y-6">
        <Card>
          <CardHeader title="Cancellation window" description="Customers can reschedule or cancel online until this many hours before the appointment." />
          <CardBody>
            <fieldset disabled={!canEdit}>
              <CancellationForm hours={policies.cancellationHours} />
            </fieldset>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Booking rules by location" description="Slot interval, buffers, lead time, horizon and checkout holds." />
          <DataTable
            className="rounded-none border-0"
            rows={locs}
            rowKey={(l) => l.id}
            empty={<EmptyState title="No locations" description="Add a location first." />}
            columns={[
              { key: "n", header: "Location", cell: (l) => <span className="font-medium">{l.name}</span> },
              { key: "o", header: "Online booking", cell: (l) => (l.bookingRules.onlineBooking ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>) },
              { key: "s", header: "Slots", cell: (l) => `${l.bookingRules.slotIntervalMin} min` },
              { key: "b", header: "Buffer", cell: (l) => `${l.bookingRules.bufferMin} min` },
              { key: "lt", header: "Lead time", cell: (l) => `${l.bookingRules.leadTimeHours} h` },
              { key: "md", header: "Horizon", cell: (l) => `${l.bookingRules.maxDaysAhead} days` },
              { key: "h", header: "Hold", cell: (l) => `${l.bookingRules.holdMinutes} min` },
              { key: "a", header: "", cell: (l) => <LinkButton href={`/admin/settings/locations/${l.id}#booking`} size="xs" variant="outline">Edit</LinkButton> },
            ]}
          />
        </Card>
      </div>
    </SectionHeader>
  );
}
