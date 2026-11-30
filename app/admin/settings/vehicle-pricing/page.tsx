import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, desc, eq } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { coveragePrices, discounts, packages, vehicleClasses, vehicleClassOverrides } from "@/lib/db/schema";
import { getLocations } from "@/lib/services/core";
import { Card, CardBody, CardHeader, DataTable, Badge, EmptyState, Tabs } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { ActionButton } from "@/components/settings/action-button";
import { ClassForm, OverrideForm, PackageForm, PriceGridForm } from "@/components/settings/catalog-forms";
import { DiscountsCard } from "@/components/settings/discount-table";
import { coverageLabel } from "@/lib/catalog/coverage";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { deleteClassOverride, deletePackage } from "../catalog-actions";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Vehicle classes & pricing" };

export default async function VehiclePricingPage({ searchParams }: { searchParams: Promise<{ tab?: string; class?: string; location?: string }> }) {
  const { ctx, section, canEdit } = await requireSection("vehicle-pricing");
  const sp = await searchParams;
  const tab = sp.tab ?? "grid";
  const db = await getDb();
  const classes = await db.select().from(vehicleClasses).where(eq(vehicleClasses.orgId, ctx.orgId)).orderBy(asc(vehicleClasses.position));
  const locs = await getLocations(db, ctx.orgId, { ids: ctx.locationIds });
  const base = "/admin/settings/vehicle-pricing";
  const tabs = [
    { key: "grid", label: "Price grid" },
    { key: "classes", label: "Vehicle classes", count: classes.length },
    { key: "overrides", label: "Make/model overrides" },
    { key: "packages", label: "Packages" },
    { key: "discounts", label: "Discount codes" },
  ].map((t) => ({ ...t, href: `${base}?tab=${t.key}` }));

  let body: React.ReactNode = null;

  if (tab === "grid") {
    const cls = classes.find((c) => c.id === sp.class) ?? classes[0];
    const locationId = sp.location && sp.location !== "all" && locs.some((l) => l.id === sp.location) ? sp.location : null;
    if (!cls) body = <EmptyState title="Add a vehicle class first" />;
    else {
      const rows = await db.select().from(coveragePrices).where(and(eq(coveragePrices.orgId, ctx.orgId), eq(coveragePrices.vehicleClassId, cls.id)));
      const toMap = (list: typeof rows) => Object.fromEntries(list.map((r) => [r.coverageKey, { priceCents: r.priceCents, removalPriceCents: r.removalPriceCents, laborMinutes: r.laborMinutes }]));
      const defaults = toMap(rows.filter((r) => r.locationId === null));
      const current = locationId ? toMap(rows.filter((r) => r.locationId === locationId)) : defaults;
      const overrideCounts = locs.map((l) => ({ id: l.id, n: rows.filter((r) => r.locationId === l.id).length }));
      body = (
        <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
          <Card className="self-start">
            <CardHeader title="Class" />
            <ul className="p-2">
              {classes.map((c) => (
                <li key={c.id}>
                  <Link href={`${base}?tab=grid&class=${c.id}&location=${locationId ?? "all"}`} aria-current={c.id === cls.id ? "page" : undefined} className={cn("flex items-center justify-between rounded-lg px-2.5 py-1.5 text-sm", c.id === cls.id ? "bg-brand/15 font-semibold ring-1 ring-brand/40" : "hover:bg-surface-2")}>
                    {c.name}
                    {c.requiresManualReview ? <Badge tone="warning">Review</Badge> : null}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardHeader
              title={`${cls.name} — ${locationId ? `${locs.find((l) => l.id === locationId)?.name} override` : "all locations"}`}
              description={cls.requiresManualReview ? "This class requires manual review: customers see “we'll confirm your price”." : "Prices before film upgrade, add-ons and tax."}
              actions={
                <nav aria-label="Price scope" className="flex flex-wrap gap-1">
                  <Link href={`${base}?tab=grid&class=${cls.id}&location=all`} className={cn("rounded-full px-2.5 py-1 text-xs", !locationId ? "bg-brand text-brand-ink" : "bg-surface-3 text-muted hover:text-fg")}>
                    All locations
                  </Link>
                  {locs.map((l) => (
                    <Link key={l.id} href={`${base}?tab=grid&class=${cls.id}&location=${l.id}`} className={cn("rounded-full px-2.5 py-1 text-xs", locationId === l.id ? "bg-brand text-brand-ink" : "bg-surface-3 text-muted hover:text-fg")}>
                      {l.name}
                      {overrideCounts.find((o) => o.id === l.id)?.n ? ` (${overrideCounts.find((o) => o.id === l.id)?.n})` : ""}
                    </Link>
                  ))}
                </nav>
              }
            />
            <CardBody>
              <PriceGridForm key={`${cls.id}:${locationId ?? "all"}`} classId={cls.id} locationId={locationId} current={current} defaults={defaults} disabled={!canEdit} />
            </CardBody>
          </Card>
        </div>
      );
    }
  }

  if (tab === "classes") {
    body = (
      <Card>
        <CardHeader
          title="Vehicle classes"
          description="Each vehicle is priced by class. Unknown or specialty vehicles can require manual review."
          actions={
            canEdit ? (
              <Dialog trigger={<><Plus className="size-4" aria-hidden /> Add class</>} title="Add a vehicle class" triggerVariant="primary">
                <ClassForm nextPosition={classes.length} />
              </Dialog>
            ) : null
          }
        />
        <DataTable
          className="rounded-none border-0"
          rows={classes}
          rowKey={(c) => c.id}
          empty={<EmptyState title="No classes yet" />}
          columns={[
            { key: "o", header: "#", className: "tabular w-10 text-muted", cell: (c) => c.position },
            { key: "n", header: "Class", cell: (c) => <span className="font-medium">{c.name}</span> },
            { key: "k", header: "Key", cell: (c) => <span className="font-mono text-xs">{c.key}</span> },
            { key: "s", header: "Surcharge", className: "tabular", cell: (c) => (c.complexitySurchargeCents ? formatCents(c.complexitySurchargeCents) : "—") },
            { key: "d", header: "Duration", className: "tabular", cell: (c) => `${c.durationMultiplierPct}%` },
            { key: "r", header: "Review", cell: (c) => (c.requiresManualReview ? <Badge tone="warning">Manual review</Badge> : <Badge tone="success">Instant price</Badge>) },
            { key: "g", header: "", cell: (c) => <Link href={`${base}?tab=grid&class=${c.id}`} className="text-xs font-medium underline">Prices</Link> },
            {
              key: "e",
              header: "",
              className: "text-right",
              cell: (c) =>
                canEdit ? (
                  <Dialog trigger="Edit" title={`Edit ${c.name}`} triggerSize="xs">
                    <ClassForm cls={c} />
                  </Dialog>
                ) : null,
            },
          ]}
        />
      </Card>
    );
  }

  if (tab === "overrides") {
    const rows = await db.select().from(vehicleClassOverrides).where(eq(vehicleClassOverrides.orgId, ctx.orgId)).orderBy(asc(vehicleClassOverrides.make), asc(vehicleClassOverrides.model));
    const classOptions = classes.map((c) => ({ id: c.id, name: c.name }));
    body = (
      <div className="space-y-6">
        {canEdit ? (
          <Card>
            <CardHeader title="Add an override" description="Force a specific make and model into a class, regardless of its body style." />
            <CardBody>
              <OverrideForm classes={classOptions} />
            </CardBody>
          </Card>
        ) : null}
        <Card>
          <DataTable
            className="rounded-none border-0"
            rows={rows}
            rowKey={(r) => r.id}
            empty={<EmptyState title="No overrides" description="Vehicles are classed from their body style until you add an override." />}
            columns={[
              { key: "v", header: "Vehicle", cell: (r) => <span className="font-medium">{r.make} {r.model}</span> },
              { key: "c", header: "Priced as", cell: (r) => classes.find((c) => c.id === r.vehicleClassId)?.name ?? "—" },
              { key: "n", header: "Note", cell: (r) => <span className="text-xs text-muted">{r.note ?? "—"}</span> },
              {
                key: "a",
                header: "",
                className: "text-right",
                cell: (r) =>
                  canEdit ? (
                    <span className="flex justify-end gap-2">
                      <Dialog trigger="Edit" title={`Edit ${r.make} ${r.model}`} triggerSize="xs" size="lg">
                        <OverrideForm classes={classOptions} override={r} />
                      </Dialog>
                      <ActionButton action={deleteClassOverride} fields={{ id: r.id }} variant="ghost" confirm={`Remove the override for ${r.make} ${r.model}?`}>
                        Remove
                      </ActionButton>
                    </span>
                  ) : null,
              },
            ]}
          />
        </Card>
      </div>
    );
  }

  if (tab === "packages") {
    const pkgs = await db.select().from(packages).where(eq(packages.orgId, ctx.orgId)).orderBy(asc(packages.position));
    body = (
      <Card>
        <CardHeader
          title="Packages"
          description="Bundles of window areas with an optional discount. Featured packages appear on the website with live prices."
          actions={
            canEdit ? (
              <Dialog trigger={<><Plus className="size-4" aria-hidden /> Add package</>} title="Add a package" triggerVariant="primary" size="lg">
                <PackageForm nextPosition={pkgs.length} />
              </Dialog>
            ) : null
          }
        />
        <DataTable
          className="rounded-none border-0"
          rows={pkgs}
          rowKey={(p) => p.id}
          empty={<EmptyState title="No packages" />}
          columns={[
            { key: "o", header: "#", className: "tabular w-10 text-muted", cell: (p) => p.position },
            { key: "n", header: "Package", cell: (p) => <div><p className="font-medium">{p.name}</p><p className="text-xs text-muted">{p.description ?? ""}</p></div> },
            { key: "c", header: "Includes", cell: (p) => <span className="text-xs">{p.coverageKeys.map(coverageLabel).join(", ")}</span> },
            { key: "d", header: "Discount", className: "tabular", cell: (p) => (p.discountCents ? formatCents(p.discountCents) : "—") },
            { key: "s", header: "Status", cell: (p) => <span className="flex gap-1">{p.isActive ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}{p.isFeatured ? <Badge tone="brand">Featured</Badge> : null}</span> },
            {
              key: "e",
              header: "",
              className: "text-right",
              cell: (p) =>
                canEdit ? (
                  <span className="flex justify-end gap-2">
                    <Dialog trigger="Edit" title={`Edit ${p.name}`} triggerSize="xs" size="lg">
                      <PackageForm pkg={p} />
                    </Dialog>
                    <ActionButton action={deletePackage} fields={{ id: p.id }} variant="ghost" confirm={`Delete the ${p.name} package? Existing estimates are not affected.`}>
                      Delete
                    </ActionButton>
                  </span>
                ) : null,
            },
          ]}
        />
      </Card>
    );
  }

  if (tab === "discounts") {
    const rows = await db.select().from(discounts).where(eq(discounts.orgId, ctx.orgId)).orderBy(desc(discounts.isActive), desc(discounts.createdAt));
    body = <DiscountsCard rows={rows} canEdit={canEdit} />;
  }

  return (
    <SectionHeader section={section} canEdit={canEdit}>
      <Tabs tabs={tabs} active={tab} />
      {body}
    </SectionHeader>
  );
}
