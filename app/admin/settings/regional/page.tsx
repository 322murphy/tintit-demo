import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { Card, CardBody, Alert } from "@/components/ui/primitives";
import { RegionalForm } from "@/components/settings/general-forms";
import { formatInTz } from "@/lib/dates";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Regional" };

export default async function RegionalSettingsPage() {
  const { ctx, section, canEdit } = await requireSection("regional");
  const db = await getDb();
  const regional = await getSetting(db, ctx.orgId, "regional");
  return (
    <SectionHeader section={section} canEdit={canEdit}>
      <Card>
        <CardBody className="space-y-4">
          <Alert tone="info">
            Times are stored in UTC and shown in each location&apos;s own time zone. The business time zone is used for reports and anything not tied to a location. Current business time: <strong>{formatInTz(new Date(), regional.timezone, "datetime")}</strong>.
          </Alert>
          <fieldset disabled={!canEdit}>
            <RegionalForm regional={regional} />
          </fieldset>
        </CardBody>
      </Card>
    </SectionHeader>
  );
}
