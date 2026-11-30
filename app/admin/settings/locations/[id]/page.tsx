import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { and, asc, desc, eq, gte, isNull, or } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { closures, installationBays, locations } from "@/lib/db/schema";
import { canAccessLocation } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { Card, CardBody, CardHeader, DataTable, Badge, PageHeader, Alert } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { ActionButton } from "@/components/settings/action-button";
import { BayForm, BookingRulesForm, ClosureForm, LocationForm, TaxForm } from "@/components/settings/location-forms";
import { zonedDateKey } from "@/lib/dates";
import { deleteClosure } from "../actions";
import { requireSection } from "../../guard";

export const metadata: Metadata = { title: "Location settings" };

export default async function LocationSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx, canEdit } = await requireSection("locations");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [loc] = await db.select().from(locations).where(and(eq(locations.id, id), eq(locations.orgId, ctx.orgId))).limit(1);
  if (!loc || !canAccessLocation(ctx, loc.id)) notFound();
  const tz = (await getSetting(db, ctx.orgId, "regional")).timezone;
  const bays = await db.select().from(installationBays).where(eq(installationBays.locationId, loc.id)).orderBy(asc(installationBays.position));
  const today = zonedDateKey(new Date(), loc.timezone);
  const upcoming = await db
    .select()
    .from(closures)
    .where(and(eq(closures.orgId, ctx.orgId), or(eq(closures.locationId, loc.id), isNull(closures.locationId)), gte(closures.date, today)))
    .orderBy(asc(closures.date));
  const past = await db
    .select()
    .from(closures)
    .where(and(eq(closures.orgId, ctx.orgId), or(eq(closures.locationId, loc.id), isNull(closures.locationId))))
    .orderBy(desc(closures.date))
    .limit(5);
  const pastOnly = past.filter((c) => c.date < today);

  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            {loc.name} {loc.isActive ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>} {loc.isSample ? <Badge tone="warning">Sample</Badge> : null}
          </span>
        }
        breadcrumbs={[{ label: "Settings", href: "/admin/settings" }, { label: "Locations", href: "/admin/settings/locations" }, { label: loc.name }]}
      />
      {!canEdit ? <Alert className="mb-4">You can view this location. Changing it requires Settings → update.</Alert> : null}
      <fieldset disabled={!canEdit} className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <CardHeader title="Details & weekly hours" />
          <CardBody>
            <LocationForm location={loc} defaultTimezone={tz} />
          </CardBody>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Tax" />
            <CardBody>
              <TaxForm location={loc} />
            </CardBody>
          </Card>
          <Card id="booking">
            <CardHeader title="Booking rules" />
            <CardBody>
              <BookingRulesForm location={loc} />
            </CardBody>
          </Card>
        </div>
        <Card className="xl:col-span-2">
          <CardHeader
            title="Installation bays"
            description="The scheduler never double-books a bay. Capabilities match service skills (e.g. windshield)."
            actions={
              canEdit ? (
                <Dialog trigger={<><Plus className="size-4" aria-hidden /> Add bay</>} title={`Add a bay to ${loc.name}`}>
                  <BayForm locationId={loc.id} nextPosition={bays.length} />
                </Dialog>
              ) : null
            }
          />
          <DataTable
            className="rounded-none border-0"
            rows={bays}
            rowKey={(b) => b.id}
            empty={<p className="px-5 py-6 text-sm text-muted">No bays yet. Online booking needs at least one active bay.</p>}
            columns={[
              { key: "o", header: "#", className: "tabular w-12", cell: (b) => b.position },
              { key: "n", header: "Bay", cell: (b) => <span className="font-medium">{b.name}</span> },
              { key: "c", header: "Capabilities", cell: (b) => <span className="flex flex-wrap gap-1">{b.capabilities.length ? b.capabilities.map((c) => <Badge key={c}>{c}</Badge>) : "—"}</span> },
              { key: "s", header: "Status", cell: (b) => (b.isActive ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>) },
              {
                key: "e",
                header: "",
                className: "text-right",
                cell: (b) =>
                  canEdit ? (
                    <Dialog trigger="Edit" title={`Edit ${b.name}`} triggerSize="xs">
                      <BayForm locationId={loc.id} bay={b} />
                    </Dialog>
                  ) : null,
              },
            ]}
          />
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader title="Closures & holidays" description="Online booking skips these dates. Business-wide closures apply to every location." />
          <CardBody className="space-y-4">
            {canEdit ? <ClosureForm locationId={loc.id} canAllLocations={ctx.locationIds === null} /> : null}
            {upcoming.length === 0 ? (
              <p className="text-sm text-muted">No upcoming closures.</p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {upcoming.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span>
                      <span className="font-medium tabular">{c.date}</span> · {c.reason} {c.locationId ? null : <Badge tone="info">All locations</Badge>}
                    </span>
                    {canEdit ? (
                      <ActionButton action={deleteClosure} fields={{ id: c.id, locationId: loc.id }} variant="ghost" confirm={`Remove the closure on ${c.date}?`}>
                        Remove
                      </ActionButton>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {pastOnly.length ? <p className="text-xs text-faint">Recent past closures: {pastOnly.map((c) => `${c.date} (${c.reason})`).join(", ")}</p> : null}
          </CardBody>
        </Card>
      </fieldset>
    </>
  );
}
