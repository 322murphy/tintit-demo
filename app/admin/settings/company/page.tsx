import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { Card, CardBody } from "@/components/ui/primitives";
import { CompanyForm } from "@/components/settings/general-forms";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Company profile" };

export default async function CompanySettingsPage() {
  const { ctx, section, canEdit } = await requireSection("company");
  const db = await getDb();
  const company = await getSetting(db, ctx.orgId, "company");
  return (
    <SectionHeader section={section} canEdit={canEdit}>
      <Card>
        <CardBody>
          <fieldset disabled={!canEdit}>
            <CompanyForm company={company} />
          </fieldset>
        </CardBody>
      </Card>
    </SectionHeader>
  );
}
