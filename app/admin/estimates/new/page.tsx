import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, desc, eq, or, sql } from "drizzle-orm";
import { Building2, Car, FilePen } from "lucide-react";
import { getDb } from "@/lib/db";
import { customers, fleetAccounts, leads, properties, propertyWindows, vehicleClasses, vehicles } from "@/lib/db/schema";
import { requireStaff, can, canAccessLocation } from "@/lib/auth/session";
import { getLocations } from "@/lib/services/core";
import { listAddons, listFilms } from "@/lib/services/catalog";
import { Alert, Badge, Card, CardBody, CardHeader, EmptyState, PageHeader } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { ProposalForm } from "@/components/crm/proposal-form";
import { FILM_TECHNOLOGY_LABELS } from "@/lib/catalog/coverage";
import { customerName, formatPhone, titleCase, vehicleLabel, cn } from "@/lib/utils";
import { CustomerStep } from "./customer-step";
import { AutoBuilder } from "./auto-builder";
import { ManualBuilder } from "./manual-builder";

export const metadata: Metadata = { title: "New estimate" };

const isUuid = (s?: string) => Boolean(s && /^[0-9a-f-]{36}$/i.test(s));
type Kind = "automotive" | "architectural" | "manual";

export default async function NewEstimatePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireStaff("estimates.create");
  const sp = await searchParams;
  const db = await getDb();
  const leadId = isUuid(sp.leadId) ? sp.leadId! : null;
  let customerId = isUuid(sp.customerId) ? sp.customerId! : null;

  const [lead] = leadId ? await db.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.orgId, ctx.orgId))).limit(1) : [];
  if (lead?.customerId && !customerId) customerId = lead.customerId;
  const [customer] = customerId ? await db.select().from(customers).where(and(eq(customers.id, customerId), eq(customers.orgId, ctx.orgId))).limit(1) : [];
  const customerOk = customer && !customer.deletedAt && canAccessLocation(ctx, customer.locationId);

  const carry: Record<string, string> = {};
  for (const k of ["leadId", "vehicleId", "propertyId", "kind"] as const) if (sp[k]) carry[k] = sp[k]!;

  if (!customerOk) {
    return (
      <>
        <PageHeader title="New estimate" breadcrumbs={[{ label: "Estimates", href: "/admin/estimates" }, { label: "New" }]} />
        {customer && customer.mergedIntoId ? <Alert tone="info" className="mb-4">That customer was merged into another profile. Choose the surviving record.</Alert> : null}
        <Card>
          <CardHeader title="Step 1 · Customer" />
          <CardBody>
            <CustomerStep carry={carry} />
          </CardBody>
        </Card>
      </>
    );
  }

  const [vehs, props, classes, locations, autoFilms, archFilms, addons, fleet] = await Promise.all([
    db
      .select()
      .from(vehicles)
      .where(and(eq(vehicles.orgId, ctx.orgId), customer.fleetAccountId ? or(eq(vehicles.customerId, customer.id), eq(vehicles.fleetAccountId, customer.fleetAccountId)) : eq(vehicles.customerId, customer.id)))
      .orderBy(desc(vehicles.createdAt)),
    db
      .select({
        p: properties,
        windows: sql<number>`(select coalesce(sum(pw.quantity), 0)::int from ${propertyWindows} pw where pw.property_id = ${sql.raw(`"properties"."id"`)})`,
        sqft: sql<number>`(select coalesce(sum(pw.width_in * pw.height_in / 144.0 * pw.quantity), 0)::float from ${propertyWindows} pw where pw.property_id = ${sql.raw(`"properties"."id"`)})`,
      })
      .from(properties)
      .where(and(eq(properties.orgId, ctx.orgId), eq(properties.customerId, customer.id)))
      .orderBy(asc(properties.name)),
    db.select().from(vehicleClasses).where(eq(vehicleClasses.orgId, ctx.orgId)).orderBy(asc(vehicleClasses.position)),
    getLocations(db, ctx.orgId, { activeOnly: true, ids: ctx.locationIds }),
    listFilms(db, ctx.orgId, "automotive"),
    listFilms(db, ctx.orgId, "architectural"),
    listAddons(db, ctx.orgId),
    customer.fleetAccountId ? db.select().from(fleetAccounts).where(eq(fleetAccounts.id, customer.fleetAccountId)).limit(1) : Promise.resolve([]),
  ]);

  const vehicleId = isUuid(sp.vehicleId) && vehs.some((v) => v.id === sp.vehicleId) ? sp.vehicleId! : null;
  const propertyId = isUuid(sp.propertyId) && props.some((p) => p.p.id === sp.propertyId) ? sp.propertyId! : null;
  const requested = sp.kind as Kind | undefined;
  const kind: Kind =
    requested && ["automotive", "architectural", "manual"].includes(requested)
      ? requested
      : propertyId
        ? "architectural"
        : vehicleId
          ? "automotive"
          : ["residential", "commercial", "property_manager"].includes(customer.type) || lead?.serviceCategory === "residential" || lead?.serviceCategory === "commercial"
            ? "architectural"
            : "automotive";
  const defaultLocationId = (lead?.locationId && canAccessLocation(ctx, lead.locationId) ? lead.locationId : null) ?? (customer.locationId && locations.some((l) => l.id === customer.locationId) ? customer.locationId : null) ?? locations[0]?.id ?? null;

  const base = new URLSearchParams({ customerId: customer.id, ...(leadId ? { leadId } : {}), ...(vehicleId ? { vehicleId } : {}), ...(propertyId ? { propertyId } : {}) });
  const kindHref = (k: Kind) => {
    const q = new URLSearchParams(base);
    q.set("kind", k);
    return `/admin/estimates/new?${q.toString()}`;
  };
  const kinds: { key: Kind; label: string; hint: string; icon: typeof Car }[] = [
    { key: "automotive", label: "Automotive", hint: "Priced by the engine per film", icon: Car },
    { key: "architectural", label: "Architectural", hint: "From property window measurements", icon: Building2 },
    { key: "manual", label: "Custom", hint: "Your own line items", icon: FilePen },
  ];

  return (
    <>
      <PageHeader title="New estimate" breadcrumbs={[{ label: "Estimates", href: "/admin/estimates" }, { label: "New" }]} />
      <Card className="mb-6">
        <CardBody className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wide text-faint">Customer</p>
            <p className="flex flex-wrap items-center gap-2 font-semibold">
              <Link href={`/admin/customers/${customer.id}`} className="hover:underline">
                {customerName(customer)}
              </Link>
              <Badge>{titleCase(customer.type)}</Badge>
              {fleet[0] ? <Badge tone="info">{fleet[0].name}</Badge> : null}
            </p>
            <p className="text-xs text-muted">{[customer.email, formatPhone(customer.phone)].filter(Boolean).join(" · ") || "No contact details"}</p>
            {lead ? (
              <p className="mt-1 text-xs text-muted">
                For lead{" "}
                <Link href={`/admin/leads/${lead.id}`} className="underline">
                  {lead.title}
                </Link>
              </p>
            ) : null}
          </div>
          {!lead ? (
            <LinkButton href="/admin/estimates/new" variant="ghost" size="sm">
              Change customer
            </LinkButton>
          ) : null}
        </CardBody>
      </Card>

      <nav aria-label="Estimate type" className="mb-6 grid gap-3 sm:grid-cols-3">
        {kinds.map((k) => (
          <Link key={k.key} href={kindHref(k.key)} aria-current={kind === k.key ? "page" : undefined} className={cn("flex items-start gap-3 rounded-xl border p-4 transition-colors", kind === k.key ? "border-brand bg-brand/10" : "border-border bg-surface hover:border-border-strong")}>
            <k.icon className={cn("mt-0.5 size-5", kind === k.key ? "text-fg" : "text-faint")} aria-hidden />
            <span>
              <span className="block font-semibold">{k.label}</span>
              <span className="block text-xs text-muted">{k.hint}</span>
            </span>
          </Link>
        ))}
      </nav>

      {locations.length === 0 ? <Alert tone="warning">You are not assigned to an active location, so estimates can&apos;t be created.</Alert> : null}

      {kind === "automotive" && locations.length ? (
        autoFilms.length ? (
          <AutoBuilder
            customerId={customer.id}
            leadId={leadId}
            vehicles={vehs.map((v) => ({ id: v.id, label: `${vehicleLabel(v)}${v.unitNumber ? ` · ${v.unitNumber}` : ""}${v.vin ? ` · …${v.vin.slice(-6)}` : ""}`, classId: v.vehicleClassId }))}
            defaultVehicleId={vehicleId}
            classes={classes.map((c) => ({ id: c.id, name: c.name, review: c.requiresManualReview }))}
            locations={locations.map((l) => ({ id: l.id, name: l.name }))}
            defaultLocationId={defaultLocationId}
            films={autoFilms.map((f) => ({ id: f.id, name: f.name, technology: FILM_TECHNOLOGY_LABELS[f.technology] ?? f.technology, tier: f.tier, vltOptions: f.vltOptions }))}
            addons={addons.map((a) => ({ id: a.id, name: a.name, priceCents: a.flatPriceCents }))}
            fleetName={fleet[0]?.name ?? null}
          />
        ) : (
          <Alert tone="warning">No active automotive films. Add films in Settings → Catalog, or build a custom estimate.</Alert>
        )
      ) : null}

      {kind === "architectural" && locations.length ? (
        props.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="No properties for this customer"
            description="Add the property and its window measurements, then build the proposal from there."
            action={
              can(ctx, "customers.update") ? (
                <LinkButton href={`/admin/properties/new?customerId=${customer.id}`} size="sm">
                  Add property
                </LinkButton>
              ) : null
            }
          />
        ) : (
          <Card className="max-w-3xl">
            <CardHeader title="Architectural proposal" description="Choose a measured property; each selected film becomes an option." />
            <CardBody>
              {props.every((p) => p.windows === 0) ? (
                <Alert tone="warning" className="mb-4">
                  None of this customer&apos;s properties have window measurements yet.{" "}
                  <Link href={`/admin/properties/${props[0].p.id}`} className="font-medium underline">
                    Record measurements
                  </Link>
                </Alert>
              ) : null}
              <ProposalForm
                customerId={customer.id}
                properties={props.map((p) => ({ id: p.p.id, name: p.p.name, windows: p.windows, sqft: p.sqft }))}
                defaultPropertyId={propertyId}
                films={archFilms.map((f) => ({ id: f.id, name: f.name, technology: FILM_TECHNOLOGY_LABELS[f.technology] ?? f.technology, warranty: f.warrantyLabel }))}
                locations={locations.map((l) => ({ id: l.id, name: l.name }))}
                defaultLocationId={defaultLocationId}
                leadId={leadId}
              />
            </CardBody>
          </Card>
        )
      ) : null}

      {kind === "manual" && locations.length ? (
        <ManualBuilder
          customerId={customer.id}
          leadId={leadId}
          locations={locations.map((l) => ({ id: l.id, name: l.name, taxRateBps: l.taxRateBps }))}
          defaultLocationId={defaultLocationId}
          vehicles={vehs.filter((v) => v.customerId === customer.id).map((v) => ({ id: v.id, label: vehicleLabel(v) }))}
          properties={props.map((p) => ({ id: p.p.id, name: p.p.name }))}
          defaultVehicleId={vehicleId}
          defaultPropertyId={propertyId}
        />
      ) : null}
    </>
  );
}
