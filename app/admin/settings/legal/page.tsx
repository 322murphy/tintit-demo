import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { Card, CardBody, CardHeader, Alert, Badge } from "@/components/ui/primitives";
import { LegalReviewForm, PoliciesForm } from "@/components/settings/general-forms";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Legal & policies" };

export default async function LegalSettingsPage() {
  const { ctx, section, canEdit } = await requireSection("legal");
  const db = await getDb();
  const policies = await getSetting(db, ctx.orgId, "policies");
  return (
    <SectionHeader section={section} canEdit={canEdit}>
      <Alert tone="warning" title="These are drafts, not legal advice" className="mb-4">
        The starter texts are generic placeholders. Have a qualified professional review them for your state, your film manufacturers&apos; warranty terms and your payment provider&apos;s requirements before relying on them. Editing any text clears the review sign-off.
      </Alert>
      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <Card>
          <CardBody>
            <fieldset disabled={!canEdit}>
              <PoliciesForm policies={policies} />
            </fieldset>
          </CardBody>
        </Card>
        <Card className="self-start">
          <CardHeader title="Legal review" />
          <CardBody className="space-y-4">
            {policies.legalReviewedAt ? (
              <p className="text-sm">
                <Badge tone="success">Reviewed</Badge> <span className="mt-1 block text-muted">{policies.legalReviewedAt}</span>
              </p>
            ) : (
              <p className="text-sm">
                <Badge tone="warning">Not reviewed</Badge>
              </p>
            )}
            {canEdit ? <LegalReviewForm /> : null}
          </CardBody>
        </Card>
      </div>
    </SectionHeader>
  );
}
