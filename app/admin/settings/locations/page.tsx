import type { Metadata } from "next";
import { eq, sql } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { installationBays } from "@/lib/db/schema";
import { getLocations } from "@/lib/services/core";
import { Card, DataTable, Badge, EmptyState } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { percentLabel } from "@/lib/money";
import { hoursLabel } from "@/lib/services/site";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Locations" };

export default async function LocationsSettingsPage() {
  const { ctx, section, canEdit } = await requireSection("locations");
  const db = await getDb();
  const locs = await getLocations(db, ctx.orgId, { ids: ctx.locationIds });
  const bays = await db.select({ locationId: installationBays.locationId, n: sql<number>`count(*) filter (where ${installationBays.isActive})::int` }).from(installationBays).where(eq(installationBays.orgId, ctx.orgId)).groupBy(installationBays.locationId);
  return (
    <SectionHeader
      section={section}
      canEdit={canEdit}
      actions={
        canEdit && ctx.locationIds === null ? (
          <LinkButton href="/admin/settings/locations/new" size="sm">
            <Plus className="size-4" aria-hidden /> Add location
          </LinkButton>
        ) : null
      }
    >
      <Card>
        <DataTable
          className="rounded-none border-0"
          rows={locs}
          rowKey={(l) => l.id}
          rowHref={(l) => `/admin/settings/locations/${l.id}`}
          empty={<EmptyState title="No locations yet" description="Add your first shop to start taking bookings." />}
          columns={[
            { key: "n", header: "Location", cell: (l) => <span>{l.name}</span> },
            { key: "a", header: "Address", cell: (l) => <span className="text-xs text-muted">{[l.addressLine1, l.city, l.state].filter(Boolean).join(", ") || "—"}</span> },
            { key: "h", header: "Monday", cell: (l) => <span className="text-xs">{hoursLabel(l.hours["1"])}</span> },
            { key: "t", header: "Tax", cell: (l) => <span className="tabular text-xs">{percentLabel(l.taxRateBps)}</span> },
            { key: "b", header: "Bays", cell: (l) => bays.find((b) => b.locationId === l.id)?.n ?? 0 },
            { key: "s", header: "Status", cell: (l) => (l.isActive ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>) },
            { key: "o", header: "Online booking", cell: (l) => (l.bookingRules.onlineBooking ? "On" : "Off") },
          ]}
        />
      </Card>
    </SectionHeader>
  );
}
