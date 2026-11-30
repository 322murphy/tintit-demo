import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { Card, CardBody } from "@/components/ui/primitives";
import { AnalyticsForm } from "@/components/settings/general-forms";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Analytics" };

export default async function AnalyticsSettingsPage() {
  const { ctx, section, canEdit } = await requireSection("analytics");
  const db = await getDb();
  const a = await getSetting(db, ctx.orgId, "analytics");
  return (
    <SectionHeader section={section} canEdit={canEdit}>
      <Card>
        <CardBody>
          <fieldset disabled={!canEdit}>
            <AnalyticsForm a={a} />
          </fieldset>
        </CardBody>
      </Card>
      <p className="mt-4 text-xs text-muted">IDs are public identifiers, not secrets. Website quote and booking events are recorded internally regardless of these tags.</p>
    </SectionHeader>
  );
}
