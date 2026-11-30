import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { Card, CardBody } from "@/components/ui/primitives";
import { MarketingPrefsForm } from "@/components/settings/general-forms";
import { getMarketingPrefs } from "@/lib/services/settings-admin";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Marketing preferences" };

export default async function MarketingSettingsPage() {
  const { ctx, section, canEdit } = await requireSection("marketing");
  const db = await getDb();
  const prefs = await getMarketingPrefs(db, ctx.orgId);
  return (
    <SectionHeader section={section} canEdit={canEdit}>
      <Card>
        <CardBody>
          <fieldset disabled={!canEdit}>
            <MarketingPrefsForm prefs={prefs} />
          </fieldset>
        </CardBody>
      </Card>
      <p className="mt-4 text-xs text-muted">Marketing messages are only sent to customers with recorded marketing consent for that channel. Every message identifies the business and includes opt-out instructions.</p>
    </SectionHeader>
  );
}
