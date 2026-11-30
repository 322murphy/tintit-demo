import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { jobs, vehicles } from "@/lib/db/schema";
import { requireCustomer } from "@/lib/auth/session";
import { vehicleLabel } from "@/lib/utils";
import { PortalTitle } from "@/components/portal/shell";
import { PortalCard } from "@/components/portal/open-doc";
import { FeedbackForm } from "@/components/portal/forms";

export const metadata = { title: "Feedback" };

export default async function FeedbackPage() {
  const ctx = await requireCustomer();
  const db = await getDb();
  const done = await db
    .select({ j: jobs, v: vehicles })
    .from(jobs)
    .leftJoin(vehicles, eq(vehicles.id, jobs.vehicleId))
    .where(and(eq(jobs.orgId, ctx.orgId), eq(jobs.customerId, ctx.customerId), inArray(jobs.status, ["completed", "ready_for_pickup", "delivered", "closed"])))
    .orderBy(desc(jobs.completedAt))
    .limit(10);
  return (
    <div>
      <PortalTitle title="Feedback" description="Tell us how we did. Every response is read by our team." />
      <PortalCard title="Share your experience">
        <FeedbackForm jobs={done.map(({ j, v }) => ({ id: j.id, label: `${v ? vehicleLabel(v) : j.title} (${j.number})` }))} />
      </PortalCard>
    </div>
  );
}
