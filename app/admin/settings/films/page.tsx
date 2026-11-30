import type { Metadata } from "next";
import { asc, eq, sql } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { filmManufacturers, filmProducts } from "@/lib/db/schema";
import { Card, CardBody, CardHeader, DataTable, Badge, EmptyState, Alert } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { ActionButton } from "@/components/settings/action-button";
import { FilmForm, ManufacturerForm, SpecBadge } from "@/components/settings/catalog-forms";
import { FILM_TECHNOLOGY_LABELS } from "@/lib/catalog/coverage";
import { formatCents, percentLabel } from "@/lib/money";
import { titleCase } from "@/lib/utils";
import { deleteManufacturer } from "../catalog-actions";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Film products" };

export default async function FilmsSettingsPage() {
  const { ctx, section, canEdit } = await requireSection("films");
  const db = await getDb();
  const mfrs = await db.select().from(filmManufacturers).where(eq(filmManufacturers.orgId, ctx.orgId)).orderBy(asc(filmManufacturers.name));
  const films = await db.select().from(filmProducts).where(eq(filmProducts.orgId, ctx.orgId)).orderBy(asc(filmProducts.position));
  const used = await db.select({ id: filmProducts.manufacturerId, n: sql<number>`count(*)::int` }).from(filmProducts).where(eq(filmProducts.orgId, ctx.orgId)).groupBy(filmProducts.manufacturerId);
  const mfrName = (id: string | null) => mfrs.find((m) => m.id === id)?.name ?? "—";
  return (
    <SectionHeader
      section={section}
      canEdit={canEdit}
      actions={
        canEdit ? (
          <Dialog trigger={<><Plus className="size-4" aria-hidden /> Add film</>} title="Add a film product" size="xl" triggerVariant="primary">
            <FilmForm manufacturers={mfrs} />
          </Dialog>
        ) : null
      }
    >
      <Alert tone="info" className="mb-4">
        Performance numbers (UV, IR, TSER, glare, VLR) appear publicly only when a film is marked <strong>specs verified</strong>, which requires a manufacturer source URL. Unverified specs stay internal.
      </Alert>
      <div className="space-y-6">
        <Card>
          <CardHeader title="Film products" description={`${films.length} products`} />
          <DataTable
            className="rounded-none border-0"
            rows={films}
            rowKey={(f) => f.id}
            empty={<EmptyState title="No films yet" description="Add the film lines you install so quotes can price them." />}
            columns={[
              {
                key: "n",
                header: "Film",
                cell: (f) => (
                  <div>
                    <p className="font-medium">
                      {f.name} {f.isSample ? <Badge tone="warning">Sample</Badge> : null}
                    </p>
                    <p className="text-xs text-muted">
                      {mfrName(f.manufacturerId)}
                      {f.series ? ` · ${f.series}` : ""}
                      {f.sku ? ` · ${f.sku}` : ""}
                    </p>
                  </div>
                ),
              },
              { key: "t", header: "Technology", cell: (f) => <span className="text-xs">{FILM_TECHNOLOGY_LABELS[f.technology] ?? f.technology}<span className="block text-muted">{titleCase(f.application)}{f.tier ? ` · ${titleCase(f.tier)}` : ""}</span></span> },
              { key: "v", header: "Shades", cell: (f) => <span className="text-xs tabular">{f.vltOptions.length ? f.vltOptions.map((v) => `${v}%`).join(" ") : "—"}</span> },
              { key: "c", header: "Cost / price", cell: (f) => <span className="text-xs tabular">{formatCents(f.costPerLinearFtCents)}/lf<span className="block text-muted">+{percentLabel(f.priceAdjustBps)} auto · {formatCents(f.pricePerSqftCents)}/sq ft</span></span> },
              { key: "s", header: "Specs", cell: (f) => <SpecBadge verified={f.specVerified} source={f.specSource} /> },
              { key: "a", header: "Status", cell: (f) => (f.isActive ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>) },
              {
                key: "e",
                header: "",
                className: "text-right",
                cell: (f) =>
                  canEdit ? (
                    <Dialog trigger="Edit" title={`Edit ${f.name}`} size="xl" triggerSize="xs">
                      <FilmForm film={f} manufacturers={mfrs} />
                    </Dialog>
                  ) : null,
              },
            ]}
          />
        </Card>
        <Card>
          <CardHeader
            title="Manufacturers"
            description="Only list brands you actually install. Partner status requires a written dealer agreement."
            actions={
              canEdit ? (
                <Dialog trigger={<><Plus className="size-4" aria-hidden /> Add manufacturer</>} title="Add a manufacturer">
                  <ManufacturerForm />
                </Dialog>
              ) : null
            }
          />
          <CardBody className="p-0 sm:p-0">
            {mfrs.length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted">No manufacturers yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {mfrs.map((m) => {
                  const n = used.find((u) => u.id === m.id)?.n ?? 0;
                  return (
                    <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium">
                          {m.name} {m.isVerifiedPartner ? <Badge tone="success">Partner</Badge> : null} {m.isSample ? <Badge tone="warning">Sample</Badge> : null}
                        </p>
                        <p className="text-xs text-muted">
                          {n} product{n === 1 ? "" : "s"}
                          {m.website ? ` · ${m.website}` : ""}
                        </p>
                      </div>
                      {canEdit ? (
                        <span className="flex gap-2">
                          <Dialog trigger="Edit" title={`Edit ${m.name}`} triggerSize="xs">
                            <ManufacturerForm m={m} />
                          </Dialog>
                          {n === 0 ? (
                            <ActionButton action={deleteManufacturer} fields={{ id: m.id }} variant="ghost" confirm={`Delete ${m.name}?`}>
                              Delete
                            </ActionButton>
                          ) : null}
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>
    </SectionHeader>
  );
}
