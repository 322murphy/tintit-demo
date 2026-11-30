import type { Metadata } from "next";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { automations } from "@/lib/db/schema";
import { can } from "@/lib/auth/session";
import { Card, CardBody, Stat, Alert } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { queueCounts } from "@/lib/services/settings-admin";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Automations" };

export default async function AutomationSettingsPage() {
  const { ctx, section, canEdit } = await requireSection("automations");
  const db = await getDb();
  const [row] = await db
    .select({ total: sql<number>`count(*)::int`, active: sql<number>`count(*) filter (where ${automations.isActive})::int`, live: sql<number>`count(*) filter (where ${automations.isLive} and ${automations.isActive})::int` })
    .from(automations)
    .where(eq(automations.orgId, ctx.orgId));
  const q = await queueCounts(db, ctx.orgId);
  return (
    <SectionHeader section={section} canEdit={canEdit} actions={can(ctx, "automations.view") ? <LinkButton href="/admin/automations" size="sm">Open automations</LinkButton> : null}>
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Automations" value={row?.total ?? 0} />
        <Stat label="Active" value={row?.active ?? 0} />
        <Stat label="Sending live" value={row?.live ?? 0} hint="Others record messages as test" />
        <Stat label="Queued steps" value={q.queued} hint={`${q.failed} failed`} />
      </div>
      <Card>
        <CardBody className="space-y-3 text-sm">
          <p>Automations react to business events (new lead, estimate sent, job delivered…) and run steps such as sending a templated message, notifying staff or creating a task.</p>
          <Alert tone="info">New automations start in test mode: messages are recorded but not delivered. Turning an automation live requires the Automations → approve permission.</Alert>
          {!can(ctx, "automations.view") ? <p className="text-muted">Your role cannot open the automations module.</p> : null}
        </CardBody>
      </Card>
    </SectionHeader>
  );
}
