import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { customers, fleetAccounts, fleetPriceOverrides, invoiceItems, invoices, jobs, locations, users, vehicleClasses, vehicles } from "@/lib/db/schema";
import { requireStaff, can, canAccessLocation } from "@/lib/auth/session";
import { getLocations, orgTimezone } from "@/lib/services/core";
import { listFilms, loadAutoCatalog } from "@/lib/services/catalog";
import { priceAutomotive } from "@/lib/pricing/automotive";
import { Alert, Badge, Card, CardBody, CardHeader, DataTable, DefinitionList, PageHeader, Stat, StatusBadge, Tabs } from "@/components/ui/primitives";
import { formatCents, percentLabel } from "@/lib/money";
import { formatInTz, relativeTime } from "@/lib/dates";
import { coverageLabel, type CoverageKey } from "@/lib/catalog/coverage";
import { customerName, formatPhone, titleCase, vehicleLabel, cn } from "@/lib/utils";
import { FleetForm } from "../fleet-form";
import { AddContactDialog, AddFleetVehicleDialog, DeleteOverrideButton, PartnerUserActions, PartnerUserForm, PriceOverrideForm, RemoveContactButton, StatementForm } from "./panels";

const isUuid = (s: string) => /^[0-9a-f-]{36}$/i.test(s);
const FULL: CoverageKey[] = ["front_two", "rear_sides", "rear_windshield"];

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  if (!isUuid(id)) return { title: "Fleet account" };
  const db = await getDb();
  const [a] = await db.select({ name: fleetAccounts.name }).from(fleetAccounts).where(eq(fleetAccounts.id, id)).limit(1);
  return { title: a?.name ?? "Fleet account" };
}

export default async function FleetAccountPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireStaff("fleet.view");
  const { id } = await params;
  const { tab = "overview" } = await searchParams;
  if (!isUuid(id)) notFound();
  const db = await getDb();
  const [acct] = await db.select().from(fleetAccounts).where(and(eq(fleetAccounts.id, id), eq(fleetAccounts.orgId, ctx.orgId))).limit(1);
  if (!acct || !canAccessLocation(ctx, acct.locationId)) notFound();

  const [contacts, vehs, overrides, jbs, invs, portalUsers, classes, TZ, loc] = await Promise.all([
    db.select().from(customers).where(and(eq(customers.orgId, ctx.orgId), eq(customers.fleetAccountId, acct.id))).orderBy(asc(customers.lastName)),
    db.select({ v: vehicles, cls: vehicleClasses.name, owner: customers }).from(vehicles).leftJoin(vehicleClasses, eq(vehicleClasses.id, vehicles.vehicleClassId)).leftJoin(customers, eq(customers.id, vehicles.customerId)).where(eq(vehicles.fleetAccountId, acct.id)).orderBy(asc(vehicles.unitNumber), desc(vehicles.createdAt)),
    db.select({ o: fleetPriceOverrides, cls: vehicleClasses }).from(fleetPriceOverrides).innerJoin(vehicleClasses, eq(vehicleClasses.id, fleetPriceOverrides.vehicleClassId)).where(eq(fleetPriceOverrides.fleetAccountId, acct.id)).orderBy(asc(vehicleClasses.position), asc(fleetPriceOverrides.coverageKey)),
    db.select().from(jobs).where(and(eq(jobs.orgId, ctx.orgId), eq(jobs.fleetAccountId, acct.id))).orderBy(desc(jobs.createdAt)).limit(100),
    db.select().from(invoices).where(and(eq(invoices.orgId, ctx.orgId), eq(invoices.fleetAccountId, acct.id))).orderBy(desc(invoices.createdAt)).limit(100),
    db.select().from(users).where(and(eq(users.orgId, ctx.orgId), eq(users.kind, "partner"), eq(users.fleetAccountId, acct.id))).orderBy(asc(users.name)),
    db.select().from(vehicleClasses).where(eq(vehicleClasses.orgId, ctx.orgId)).orderBy(asc(vehicleClasses.position)),
    orgTimezone(db, ctx.orgId),
    acct.locationId ? db.select().from(locations).where(eq(locations.id, acct.locationId)).limit(1) : Promise.resolve([]),
  ]);

  const doneIds = jbs.filter((j) => ["completed", "ready_for_pickup", "delivered", "closed"].includes(j.status)).map((j) => j.id);
  const billed = doneIds.length
    ? new Set((await db.select({ j: invoiceItems.jobId }).from(invoiceItems).innerJoin(invoices, eq(invoices.id, invoiceItems.invoiceId)).where(and(inArray(invoiceItems.jobId, doneIds), sql`${invoices.status} <> 'void'`))).map((r) => r.j))
    : new Set<string | null>();
  const unbilled = jbs.filter((j) => doneIds.includes(j.id) && !billed.has(j.id));
  const open = invs.filter((i) => ["unpaid", "sent", "partially_paid", "overdue"].includes(i.status));
  const balance = open.reduce((s, i) => s + i.totalCents - i.paidCents - i.creditedCents, 0);
  const pastDue = open.filter((i) => i.status === "overdue" || (i.dueAt && i.dueAt < new Date())).reduce((s, i) => s + i.totalCents - i.paidCents - i.creditedCents, 0);
  const utilization = acct.creditLimitCents ? Math.min(100, Math.round((balance / acct.creditLimitCents) * 100)) : 0;
  const ytd = invs.filter((i) => i.status !== "void" && i.issuedAt && i.issuedAt.getFullYear() === new Date().getFullYear()).reduce((s, i) => s + i.totalCents, 0);
  const canEdit = can(ctx, "fleet.update");

  let examples: { film: string; retail: number; account: number; ok: boolean; reasons: string[] }[] = [];
  let exampleClass: string | null = null;
  if (tab === "pricing") {
    const sedan = classes.find((c) => c.key === "sedan") ?? classes.find((c) => !c.requiresManualReview);
    const locId = acct.locationId ?? (await getLocations(db, ctx.orgId, { activeOnly: true }))[0]?.id;
    if (sedan && locId) {
      exampleClass = sedan.name;
      const films = await listFilms(db, ctx.orgId, "automotive");
      examples = await Promise.all(
        films.map(async (f) => {
          const retail = priceAutomotive({ coverage: FULL, removal: [] }, await loadAutoCatalog(db, ctx.orgId, { vehicleClassId: sedan.id, filmId: f.id, locationId: locId }));
          const account = priceAutomotive({ coverage: FULL, removal: [] }, await loadAutoCatalog(db, ctx.orgId, { vehicleClassId: sedan.id, filmId: f.id, locationId: locId, fleetAccountId: acct.id }));
          return { film: f.name, retail: retail.totalCents, account: account.totalCents, ok: retail.ok && account.ok, reasons: [...retail.manualReview.reasons, ...account.manualReview.reasons] };
        }),
      );
    }
  }

  const tabs = [
    { key: "overview", label: "Overview" },
    { key: "contacts", label: "Contacts", count: contacts.length },
    { key: "vehicles", label: "Vehicles", count: vehs.length },
    { key: "pricing", label: "Pricing", count: overrides.length },
    { key: "jobs", label: "Jobs", count: jbs.length },
    { key: "invoices", label: "Invoices", count: invs.length },
    { key: "portal", label: "Partner portal", count: portalUsers.length },
    ...(canEdit ? [{ key: "edit", label: "Edit" }] : []),
  ].map((t) => ({ ...t, href: `/admin/fleet/${acct.id}?tab=${t.key}` }));
  const allLocations = canEdit && tab === "edit" ? await getLocations(db, ctx.orgId, { activeOnly: true, ids: ctx.locationIds }) : [];

  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {acct.name}
            <Badge tone={acct.type === "dealership" ? "info" : "neutral"}>{titleCase(acct.type)}</Badge>
            <StatusBadge status={acct.status === "on_hold" ? "pending" : acct.status === "closed" ? "inactive" : "active"} label={titleCase(acct.status)} />
            {acct.isSample ? <Badge tone="warning">Sample</Badge> : null}
          </span>
        }
        description={[acct.billingEmail, formatPhone(acct.phone), loc[0]?.name].filter(Boolean).join(" · ") || undefined}
        breadcrumbs={[{ label: "Fleet accounts", href: "/admin/fleet" }, { label: acct.name }]}
      />
      {acct.status === "on_hold" ? <Alert tone="warning" className="mb-4">This account is on hold — confirm payment status before scheduling new work.</Alert> : null}
      {acct.creditLimitCents > 0 && balance > acct.creditLimitCents ? <Alert tone="danger" className="mb-4">Balance {formatCents(balance)} exceeds the {formatCents(acct.creditLimitCents)} credit limit.</Alert> : null}

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Balance"
          value={formatCents(balance)}
          hint={
            acct.creditLimitCents ? (
              <span className="flex w-full items-center gap-2">
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3">
                  <span className={cn("block h-full rounded-full", utilization >= 90 ? "bg-danger" : utilization >= 70 ? "bg-warning" : "bg-success")} style={{ width: `${utilization}%` }} />
                </span>
                {utilization}% of {formatCents(acct.creditLimitCents, { compact: true })}
              </span>
            ) : (
              "No credit limit"
            )
          }
        />
        <Stat label="Past due" value={<span className={pastDue ? "text-danger" : undefined}>{formatCents(pastDue)}</span>} hint={`${open.length} open invoice${open.length === 1 ? "" : "s"}`} />
        <Stat label="Ready to bill" value={unbilled.length} hint={formatCents(unbilled.reduce((s, j) => s + j.priceTotalCents, 0))} href={`/admin/fleet/${acct.id}?tab=invoices`} />
        <Stat label="Billed this year" value={formatCents(ytd)} hint={`${vehs.length} vehicles on file`} />
      </div>

      <Tabs tabs={tabs} active={tab} />

      {tab === "overview" ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader title="Account terms" />
            <CardBody>
              <DefinitionList
                items={[
                  { label: "Payment terms", value: acct.paymentTermsDays ? `Net ${acct.paymentTermsDays}` : "Due on receipt" },
                  { label: "Credit limit", value: acct.creditLimitCents ? formatCents(acct.creditLimitCents) : "None" },
                  { label: "Account discount", value: acct.discountBps ? `${percentLabel(acct.discountBps)} off film (non-overridden lines)` : "None" },
                  { label: "Price overrides", value: overrides.length ? `${overrides.length} class/coverage prices` : "None" },
                  { label: "PO required", value: acct.poRequired ? "Yes — every invoice" : "No" },
                  { label: "Billing address", value: [acct.billingAddress.line1, acct.billingAddress.city, acct.billingAddress.state, acct.billingAddress.postalCode].filter(Boolean).join(", ") || "—" },
                  { label: "Servicing location", value: loc[0]?.name ?? "Any" },
                  { label: "Notes", value: acct.notes ?? "—" },
                ]}
              />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Recent jobs" />
            <CardBody className="py-2">
              {jbs.length === 0 ? <p className="py-2 text-sm text-muted">No jobs yet.</p> : null}
              <ul className="divide-y divide-border">
                {jbs.slice(0, 6).map((j) => (
                  <li key={j.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <Link href={`/admin/jobs/${j.id}`} className="min-w-0 truncate hover:underline">
                      {j.number} · {j.title}
                    </Link>
                    <StatusBadge status={j.status} />
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>
        </div>
      ) : null}

      {tab === "contacts" ? (
        <Card>
          <CardHeader title="Contacts" description="Statements are addressed to the first contact. Contacts can be given partner portal logins." actions={canEdit ? <AddContactDialog accountId={acct.id} /> : null} />
          <DataTable
            className="rounded-none border-0"
            rows={contacts}
            rowKey={(c) => c.id}
            empty={<p className="px-5 py-6 text-sm text-muted">No contacts yet. Add a billing contact before creating statements.</p>}
            columns={[
              { key: "n", header: "Name", cell: (c) => <Link href={`/admin/customers/${c.id}`} className="font-medium hover:underline">{customerName(c)}</Link> },
              { key: "e", header: "Email", cell: (c) => <span className="text-sm">{c.email ?? "—"}</span> },
              { key: "p", header: "Phone", cell: (c) => <span className="text-sm">{formatPhone(c.phone) || "—"}</span> },
              { key: "portal", header: "Portal", cell: (c) => (portalUsers.some((u) => u.customerId === c.id && u.isActive) ? <Badge tone="success">Has login</Badge> : <span className="text-xs text-faint">—</span>) },
              ...(canEdit ? [{ key: "x", header: "", className: "text-right", cell: (c: (typeof contacts)[number]) => <RemoveContactButton accountId={acct.id} customerId={c.id} name={customerName(c)} /> }] : []),
            ]}
          />
        </Card>
      ) : null}

      {tab === "vehicles" ? (
        <Card>
          <CardHeader title="Account vehicles" actions={canEdit ? <AddFleetVehicleDialog accountId={acct.id} contacts={contacts.map((c) => ({ id: c.id, name: customerName(c) }))} classes={classes.map((c) => ({ id: c.id, name: c.name }))} /> : null} />
          <DataTable
            className="rounded-none border-0"
            rows={vehs}
            rowKey={(r) => r.v.id}
            rowHref={(r) => `/admin/vehicles/${r.v.id}`}
            empty={<p className="px-5 py-6 text-sm text-muted">No vehicles on this account.</p>}
            columns={[
              { key: "u", header: "Unit #", cell: (r) => <span className="font-mono text-xs">{r.v.unitNumber ?? "—"}</span> },
              { key: "v", header: "Vehicle", cell: (r) => vehicleLabel(r.v) },
              { key: "c", header: "Class", cell: (r) => r.cls ?? <span className="text-xs text-warning">Unclassified</span> },
              { key: "vin", header: "VIN / plate", cell: (r) => <span className="font-mono text-xs">{[r.v.vin, r.v.plate].filter(Boolean).join(" · ") || "—"}</span> },
              { key: "o", header: "Contact", cell: (r) => <span className="text-sm">{r.owner ? customerName(r.owner) : "—"}</span> },
            ]}
          />
        </Card>
      ) : null}

      {tab === "pricing" ? (
        <div className="space-y-6">
          <Card>
            <CardHeader title="Account pricing" description={`${acct.discountBps ? `${percentLabel(acct.discountBps)} account discount on film lines` : "No account discount"}. Overrides replace the retail price for a class and coverage (the discount does not stack on overridden lines).`} />
            {canEdit ? (
              <CardBody className="border-b border-border">
                <PriceOverrideForm accountId={acct.id} classes={classes.map((c) => ({ id: c.id, name: c.name }))} />
              </CardBody>
            ) : null}
            <DataTable
              className="rounded-none border-0"
              rows={overrides}
              rowKey={(r) => r.o.id}
              empty={<p className="px-5 py-6 text-sm text-muted">No price overrides — retail prices less the account discount apply.</p>}
              columns={[
                { key: "c", header: "Vehicle class", cell: (r) => r.cls.name },
                { key: "k", header: "Coverage", cell: (r) => coverageLabel(r.o.coverageKey) },
                { key: "p", header: "Account price", className: "tabular text-right", headerClassName: "text-right", cell: (r) => formatCents(r.o.priceCents) },
                ...(canEdit ? [{ key: "x", header: "", className: "text-right", cell: (r: (typeof overrides)[number]) => <DeleteOverrideButton accountId={acct.id} id={r.o.id} /> }] : []),
              ]}
            />
          </Card>
          <Card>
            <CardHeader title={`Example: ${exampleClass ?? "sedan"} — full vehicle (front, rear sides, back glass)`} description="Calculated live by the pricing engine, including package savings and tax." />
            <DataTable
              className="rounded-none border-0"
              rows={examples}
              rowKey={(r) => r.film}
              empty={<p className="px-5 py-6 text-sm text-muted">No automotive films or vehicle classes configured.</p>}
              columns={[
                { key: "f", header: "Film", cell: (r) => r.film },
                { key: "r", header: "Retail", className: "tabular text-right", headerClassName: "text-right", cell: (r) => (r.ok ? formatCents(r.retail) : "—") },
                { key: "a", header: "Account", className: "tabular text-right font-semibold", headerClassName: "text-right", cell: (r) => (r.ok ? formatCents(r.account) : <span className="text-xs font-normal text-warning">{r.reasons[0] ?? "Needs review"}</span>) },
                { key: "s", header: "Savings", className: "tabular text-right", headerClassName: "text-right", cell: (r) => (r.ok ? <span className="text-success">{formatCents(r.retail - r.account)} ({r.retail ? Math.round(((r.retail - r.account) / r.retail) * 100) : 0}%)</span> : "—") },
              ]}
            />
          </Card>
        </div>
      ) : null}

      {tab === "jobs" ? (
        <Card>
          <CardHeader title="Jobs" />
          <DataTable
            className="rounded-none border-0"
            rows={jbs}
            rowKey={(j) => j.id}
            rowHref={(j) => `/admin/jobs/${j.id}`}
            empty={<p className="px-5 py-6 text-sm text-muted">No jobs for this account.</p>}
            columns={[
              { key: "n", header: "Job", cell: (j) => j.number },
              { key: "t", header: "Title", cell: (j) => <span className="text-sm">{j.title}</span> },
              { key: "s", header: "Status", cell: (j) => <span className="flex gap-1"><StatusBadge status={j.status} />{unbilled.some((u) => u.id === j.id) ? <Badge tone="warning">To bill</Badge> : null}</span> },
              { key: "po", header: "PO", cell: (j) => <span className="text-xs">{j.poNumber ?? "—"}</span> },
              { key: "d", header: "Date", cell: (j) => <span className="text-xs text-muted">{formatInTz(j.completedAt ?? j.scheduledStart ?? j.createdAt, TZ, "date")}</span> },
              { key: "p", header: "Price", className: "tabular text-right", headerClassName: "text-right", cell: (j) => formatCents(j.priceTotalCents) },
            ]}
          />
        </Card>
      ) : null}

      {tab === "invoices" ? (
        <div className="space-y-6">
          {canEdit && can(ctx, "invoices.create") ? (
            <Card>
              <CardHeader title="Consolidated statement" description={`Bills every completed, uninvoiced job on one invoice due net ${acct.paymentTermsDays}.`} />
              <CardBody>
                <StatementForm accountId={acct.id} poRequired={acct.poRequired} unbilled={unbilled.length} />
              </CardBody>
            </Card>
          ) : null}
          <Card>
            <CardHeader title="Invoices" />
            <DataTable
              className="rounded-none border-0"
              rows={invs}
              rowKey={(i) => i.id}
              rowHref={(i) => `/admin/invoices/${i.id}`}
              empty={<p className="px-5 py-6 text-sm text-muted">No invoices yet.</p>}
              columns={[
                { key: "n", header: "Number", cell: (i) => i.number },
                { key: "k", header: "Kind", cell: (i) => titleCase(i.kind) },
                { key: "po", header: "PO", cell: (i) => <span className="text-xs">{i.poNumber ?? "—"}</span> },
                { key: "s", header: "Status", cell: (i) => <StatusBadge status={i.status} /> },
                { key: "d", header: "Due", cell: (i) => <span className="text-xs text-muted">{i.dueAt ? formatInTz(i.dueAt, TZ, "date") : "—"}</span> },
                { key: "t", header: "Total", className: "tabular text-right", headerClassName: "text-right", cell: (i) => formatCents(i.totalCents) },
                { key: "b", header: "Balance", className: "tabular text-right", headerClassName: "text-right", cell: (i) => formatCents(Math.max(0, i.totalCents - i.paidCents - i.creditedCents)) },
              ]}
            />
          </Card>
        </div>
      ) : null}

      {tab === "portal" ? (
        <div className="space-y-6">
          {canEdit ? (
            <Card>
              <CardHeader title="Give portal access" description="Partners can see their account's vehicles, jobs and invoices, and request work at /partner." />
              <CardBody>
                <PartnerUserForm accountId={acct.id} contacts={contacts.map((c) => ({ id: c.id, name: customerName(c), email: c.email }))} />
              </CardBody>
            </Card>
          ) : null}
          <Card>
            <CardHeader title="Portal users" />
            <DataTable
              className="rounded-none border-0"
              rows={portalUsers}
              rowKey={(u) => u.id}
              empty={<p className="px-5 py-6 text-sm text-muted">No partner portal users.</p>}
              columns={[
                { key: "n", header: "Name", cell: (u) => <span className="font-medium">{u.name}</span> },
                { key: "e", header: "Email", cell: (u) => <span className="text-sm">{u.email}</span> },
                { key: "s", header: "Status", cell: (u) => <StatusBadge status={u.isActive ? "active" : "inactive"} /> },
                { key: "l", header: "Last sign-in", cell: (u) => <span className="text-xs text-muted">{u.lastLoginAt ? relativeTime(u.lastLoginAt) : "Never"}</span> },
                ...(canEdit ? [{ key: "x", header: "", className: "text-right", cell: (u: (typeof portalUsers)[number]) => <PartnerUserActions accountId={acct.id} userId={u.id} active={u.isActive} /> }] : []),
              ]}
            />
          </Card>
        </div>
      ) : null}

      {tab === "edit" && canEdit ? (
        <Card className="max-w-3xl">
          <CardBody>
            <FleetForm account={acct} locations={allLocations.map((l) => ({ id: l.id, name: l.name }))} />
          </CardBody>
        </Card>
      ) : null}
    </>
  );
}
