import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { customers, users } from "@/lib/db/schema";
import { requireStaff, canAccessLocation } from "@/lib/auth/session";
import { activeLocationId } from "@/lib/auth/location";
import { getLocations } from "@/lib/services/core";
import { PageHeader } from "@/components/ui/primitives";
import { customerName } from "@/lib/utils";
import { LeadForm } from "./lead-form";

export const metadata: Metadata = { title: "New lead" };

export default async function NewLeadPage({ searchParams }: { searchParams: Promise<{ customerId?: string }> }) {
  const ctx = await requireStaff("leads.create");
  const { customerId } = await searchParams;
  const db = await getDb();
  const [locations, staff, active] = await Promise.all([
    getLocations(db, ctx.orgId, { activeOnly: true, ids: ctx.locationIds }),
    db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.orgId, ctx.orgId), eq(users.kind, "staff"), eq(users.isActive, true))).orderBy(users.name),
    activeLocationId(ctx),
  ]);
  let customer = null;
  if (customerId && /^[0-9a-f-]{36}$/i.test(customerId)) {
    const [c] = await db.select().from(customers).where(and(eq(customers.id, customerId), eq(customers.orgId, ctx.orgId))).limit(1);
    if (c && !c.deletedAt && canAccessLocation(ctx, c.locationId)) customer = { id: c.id, name: customerName(c), email: c.email, phone: c.phone, fleetAccountId: c.fleetAccountId, locationId: c.locationId };
  }
  return (
    <>
      <PageHeader title="New lead" description="Log a phone call, walk-in or referral. New leads trigger the lead automation (assignment, acknowledgement, call task)." breadcrumbs={[{ label: "Leads", href: "/admin/leads" }, { label: "New" }]} />
      <div className="max-w-3xl">
        <LeadForm customer={customer} locations={locations.map((l) => ({ id: l.id, name: l.name }))} staff={staff} defaultLocationId={customer?.locationId ?? active ?? locations[0]?.id ?? null} currentUserId={ctx.userId} />
      </div>
    </>
  );
}
