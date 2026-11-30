import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { Card, CardBody } from "@/components/ui/primitives";
import { BrandingForm } from "@/components/settings/general-forms";
import { listMediaOptions } from "@/lib/services/cms";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Branding" };

export default async function BrandingSettingsPage() {
  const { ctx, section, canEdit } = await requireSection("branding");
  const db = await getDb();
  const s = await getSettings(db, ctx.orgId);
  const media = await listMediaOptions(db, ctx.orgId);
  return (
    <SectionHeader section={section} canEdit={canEdit}>
      <Card>
        <CardBody>
          <fieldset disabled={!canEdit}>
            <BrandingForm branding={s.branding} logoUrl={s.company.logoUrl} faviconUrl={s.company.faviconUrl} media={media} />
          </fieldset>
        </CardBody>
      </Card>
    </SectionHeader>
  );
}
