import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { filmProducts } from "@/lib/db/schema";
import { getSetting } from "@/lib/settings";
import { Card, CardBody, CardHeader, Badge, EmptyState } from "@/components/ui/primitives";
import { FilmWarrantyForm, PolicyTextForm } from "@/components/settings/general-forms";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Warranty templates" };

export default async function WarrantySettingsPage() {
  const { ctx, section, canEdit } = await requireSection("warranty");
  const db = await getDb();
  const policies = await getSetting(db, ctx.orgId, "policies");
  const films = await db.select().from(filmProducts).where(eq(filmProducts.orgId, ctx.orgId)).orderBy(asc(filmProducts.position));
  return (
    <SectionHeader section={section} canEdit={canEdit}>
      <div className="space-y-6">
        <Card>
          <CardHeader title="Warranty policy" description="Shown on every warranty certificate and the website warranty page." />
          <CardBody>
            <fieldset disabled={!canEdit}>
              <PolicyTextForm field="warrantyPolicy" label="Policy text" value={policies.warrantyPolicy} rows={6} hint="Have this reviewed with your film manufacturer's warranty terms." />
            </fieldset>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Per-film warranty" description="Label, duration and terms copied to each warranty when it is issued." />
          <CardBody>
            {films.length === 0 ? (
              <EmptyState title="No film products yet" description="Add films in Settings → Film products." />
            ) : (
              <fieldset disabled={!canEdit} className="divide-y divide-border">
                {films.map((f) => (
                  <details key={f.id} className="group py-3 first:pt-0">
                    <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-medium">
                        {f.name} {!f.isActive ? <Badge>Inactive</Badge> : null} {f.isSample ? <Badge tone="warning">Sample</Badge> : null}
                      </span>
                      <span className="text-xs text-muted">
                        {f.warrantyLabel ?? "No label"} · {f.warrantyMonths ? `${f.warrantyMonths} months` : "Lifetime / unspecified"}
                      </span>
                    </summary>
                    <div className="mt-3">
                      <FilmWarrantyForm film={f} />
                    </div>
                  </details>
                ))}
              </fieldset>
            )}
          </CardBody>
        </Card>
      </div>
    </SectionHeader>
  );
}
