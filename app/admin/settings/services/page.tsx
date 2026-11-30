import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { serviceCategories, services } from "@/lib/db/schema";
import { Card, CardBody, CardHeader, DataTable, Badge, EmptyState } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { CategoryForm, ServiceForm, ServiceTogglesForm } from "@/components/settings/catalog-forms";
import { formatCents } from "@/lib/money";
import { titleCase } from "@/lib/utils";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Services" };

export default async function ServicesSettingsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { ctx, section, canEdit } = await requireSection("services");
  const { view = "details" } = await searchParams;
  const db = await getDb();
  const cats = await db.select().from(serviceCategories).where(eq(serviceCategories.orgId, ctx.orgId)).orderBy(asc(serviceCategories.position));
  const rows = await db.select().from(services).where(eq(services.orgId, ctx.orgId)).orderBy(asc(services.position));
  const groups = cats.map((c) => ({ category: c, services: rows.filter((s) => s.categoryId === c.id) }));
  const catOptions = cats.map((c) => ({ id: c.id, name: c.name }));
  return (
    <SectionHeader
      section={section}
      canEdit={canEdit}
      actions={
        canEdit ? (
          <>
            <Dialog trigger="New category" title="Add a service category">
              <CategoryForm />
            </Dialog>
            <Dialog trigger={<><Plus className="size-4" aria-hidden /> Add service</>} title="Add a service" size="lg" triggerVariant="primary">
              <ServiceForm categories={catOptions} nextPosition={rows.length} />
            </Dialog>
          </>
        ) : null
      }
    >
      <div className="mb-4 flex gap-2 text-sm">
        <a href="?view=details" aria-current={view === "details" ? "page" : undefined} className={`rounded-lg px-3 py-1.5 ${view === "details" ? "bg-surface-3 font-semibold" : "text-muted hover:bg-surface-2"}`}>
          Details
        </a>
        <a href="?view=availability" aria-current={view === "availability" ? "page" : undefined} className={`rounded-lg px-3 py-1.5 ${view === "availability" ? "bg-surface-3 font-semibold" : "text-muted hover:bg-surface-2"}`}>
          Quick availability
        </a>
      </div>
      {view === "availability" ? (
        <Card>
          <CardBody>
            <ServiceTogglesForm groups={groups.map((g) => ({ name: g.category.name, services: g.services }))} disabled={!canEdit} />
          </CardBody>
        </Card>
      ) : groups.length === 0 ? (
        <EmptyState title="No service categories" description="Create a category, then add services to it." />
      ) : (
        <div className="space-y-6">
          {groups.map(({ category, services: list }) => (
            <Card key={category.id}>
              <CardHeader
                title={
                  <span className="flex items-center gap-2">
                    {category.name} {!category.isEnabled ? <Badge>Disabled</Badge> : null}
                  </span>
                }
                description={`${list.length} service${list.length === 1 ? "" : "s"}`}
                actions={
                  canEdit ? (
                    <Dialog trigger="Edit category" title={`Edit ${category.name}`} triggerSize="xs">
                      <CategoryForm category={category} />
                    </Dialog>
                  ) : null
                }
              />
              <DataTable
                className="rounded-none border-0"
                rows={list}
                rowKey={(s) => s.id}
                empty={<p className="px-5 py-6 text-sm text-muted">No services in this category.</p>}
                columns={[
                  { key: "o", header: "#", className: "tabular w-10 text-muted", cell: (s) => s.position },
                  {
                    key: "n",
                    header: "Service",
                    cell: (s) => (
                      <div>
                        <p className="font-medium">{s.name}</p>
                        <p className="text-xs text-muted">{s.shortDescription ?? "—"}</p>
                      </div>
                    ),
                  },
                  { key: "m", header: "Pricing", cell: (s) => <span className="text-xs">{s.pricingMode === "flat" ? formatCents(s.flatPriceCents) : titleCase(s.pricingMode)}</span> },
                  { key: "d", header: "Duration", cell: (s) => <span className="text-xs tabular">{s.durationMin} min</span> },
                  {
                    key: "s",
                    header: "Status",
                    cell: (s) => (
                      <span className="flex flex-wrap gap-1">
                        {s.isEnabled ? <Badge tone="success">Offered</Badge> : <Badge>Off</Badge>}
                        {s.showOnWebsite ? <Badge tone="info">Website</Badge> : null}
                        {!s.taxable ? <Badge>Non-taxable</Badge> : null}
                      </span>
                    ),
                  },
                  {
                    key: "e",
                    header: "",
                    className: "text-right",
                    cell: (s) =>
                      canEdit ? (
                        <Dialog trigger="Edit" title={`Edit ${s.name}`} size="lg" triggerSize="xs">
                          <ServiceForm service={s} categories={catOptions} />
                        </Dialog>
                      ) : null,
                  },
                ]}
              />
            </Card>
          ))}
        </div>
      )}
    </SectionHeader>
  );
}
