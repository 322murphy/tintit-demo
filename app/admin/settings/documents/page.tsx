import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { Card, CardBody, CardHeader, Alert } from "@/components/ui/primitives";
import { PolicyTextForm, SequenceForm } from "@/components/settings/general-forms";
import { listSequences } from "@/lib/services/settings-admin";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Estimates & invoices" };

export default async function DocumentsSettingsPage() {
  const { ctx, section, canEdit } = await requireSection("documents");
  const db = await getDb();
  const policies = await getSetting(db, ctx.orgId, "policies");
  const sequences = await listSequences(db, ctx.orgId);
  return (
    <SectionHeader section={section} canEdit={canEdit}>
      <div className="space-y-6">
        <Card>
          <CardHeader title="Estimate terms" description="Printed on every estimate and captured with the customer's signature." />
          <CardBody>
            <fieldset disabled={!canEdit}>
              <PolicyTextForm field="estimateTerms" label="Terms text" value={policies.estimateTerms} rows={6} />
            </fieldset>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Document numbering" description="Prefix and the next number issued for each document type." />
          <CardBody className="space-y-4">
            <Alert tone="warning">Numbers must stay unique. The next number can only move forward — lowering it could collide with documents already issued.</Alert>
            <fieldset disabled={!canEdit} className="divide-y divide-border">
              {sequences.map((s) => (
                <div key={s.key} className="py-3 first:pt-0 last:pb-0">
                  <SequenceForm seq={s} />
                </div>
              ))}
            </fieldset>
          </CardBody>
        </Card>
      </div>
    </SectionHeader>
  );
}
