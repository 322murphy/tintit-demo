import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { Card, CardBody, Alert } from "@/components/ui/primitives";
import { ArchitecturalForm } from "@/components/settings/general-forms";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Residential & commercial estimating" };

export default async function ArchitecturalSettingsPage() {
  const { ctx, section, canEdit } = await requireSection("architectural");
  const db = await getDb();
  const a = await getSetting(db, ctx.orgId, "architectural");
  return (
    <SectionHeader section={section} canEdit={canEdit}>
      <Alert tone="info" className="mb-4">
        Flat-glass estimates are calculated from measured windows: film area plus waste, labor minutes at your hourly rate, access equipment and travel, then overhead and target margin. Film prices per square foot are set on each film product.
      </Alert>
      <Card>
        <CardBody>
          <fieldset disabled={!canEdit}>
            <ArchitecturalForm a={a} />
          </fieldset>
        </CardBody>
      </Card>
    </SectionHeader>
  );
}
