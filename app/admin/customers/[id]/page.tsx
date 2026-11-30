import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { FileText, Image as ImageIcon, Mail, MessagesSquare, Phone, Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { activities, customers, estimates, invoices, jobs, payments, properties, users, vehicleClasses, vehicles, warranties, appointments, fleetAccounts, conversations, referrals, files } from "@/lib/db/schema";
import { requireStaff, can, canAccessLocation } from "@/lib/auth/session";
import { getLocations, orgTimezone } from "@/lib/services/core";
import { Card, CardBody, CardHeader, DataTable, DefinitionList, PageHeader, StatusBadge, Tabs, Badge, Stat, EmptyState } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { LinkButton } from "@/components/ui/button";
import { formatCents } from "@/lib/money";
import { formatInTz, relativeTime } from "@/lib/dates";
import { customerName, formatPhone, titleCase, vehicleLabel } from "@/lib/utils";
import { CustomerForm } from "../customer-form";
import { NoteForm, VehicleForm, ConsentForm, MergeDialog, FileUploadForm } from "./panels";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const db = await getDb();
  const [c] = await db.select().from(customers).where(eq(customers.id, id)).limit(1);
  return { title: c ? customerName(c) : "Customer" };
}

export default async function CustomerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireStaff("customers.view");
  const { id } = await params;
  const { tab = "overview" } = await searchParams;
  const db = await getDb();
  const [c] = await db.select().from(customers).where(and(eq(customers.id, id), eq(customers.orgId, ctx.orgId))).limit(1);
  if (!c || !canAccessLocation(ctx, c.locationId)) notFound();
  if (c.mergedIntoId) {
    return <EmptyState title="This record was merged" description="It now lives on another customer profile." action={<LinkButton href={`/admin/customers/${c.mergedIntoId}`}>Open merged profile</LinkButton>} />;
  }

  const [convs, referralsMade, docs] = await Promise.all([
    db.select().from(conversations).where(and(eq(conversations.orgId, ctx.orgId), eq(conversations.customerId, c.id))).orderBy(desc(conversations.lastMessageAt)).limit(5),
    db
      .select({ r: referrals, referred: customers })
      .from(referrals)
      .leftJoin(customers, eq(customers.id, referrals.referredCustomerId))
      .where(and(eq(referrals.orgId, ctx.orgId), eq(referrals.referrerCustomerId, c.id)))
      .orderBy(desc(referrals.createdAt)),
    db.select({ f: files, by: users.name }).from(files).leftJoin(users, eq(users.id, files.uploadedBy)).where(and(eq(files.orgId, ctx.orgId), eq(files.entityType, "customer"), eq(files.entityId, c.id))).orderBy(desc(files.createdAt)),
  ]);
  const referredBy = c.referredByCustomerId ? (await db.select().from(customers).where(and(eq(customers.id, c.referredByCustomerId), eq(customers.orgId, ctx.orgId))).limit(1))[0] ?? null : null;

  const [vehs, props, ests, jbs, invs, wars, appts, acts, classes] = await Promise.all([
    db.select().from(vehicles).where(eq(vehicles.customerId, c.id)).orderBy(desc(vehicles.createdAt)),
    db.select().from(properties).where(eq(properties.customerId, c.id)),
    db.select().from(estimates).where(eq(estimates.customerId, c.id)).orderBy(desc(estimates.createdAt)),
    db.select().from(jobs).where(eq(jobs.customerId, c.id)).orderBy(desc(jobs.createdAt)),
    db.select().from(invoices).where(eq(invoices.customerId, c.id)).orderBy(desc(invoices.createdAt)),
    db.select().from(warranties).where(eq(warranties.customerId, c.id)).orderBy(desc(warranties.createdAt)),
    db.select().from(appointments).where(eq(appointments.customerId, c.id)).orderBy(desc(appointments.startsAt)).limit(20),
    db.select({ a: activities, user: users.name }).from(activities).leftJoin(users, eq(users.id, activities.userId)).where(eq(activities.customerId, c.id)).orderBy(desc(activities.createdAt)).limit(100),
    db.select().from(vehicleClasses).where(eq(vehicleClasses.orgId, ctx.orgId)),
  ]);
  const fleet = c.fleetAccountId ? (await db.select().from(fleetAccounts).where(eq(fleetAccounts.id, c.fleetAccountId)).limit(1))[0] : null;
  const assigned = c.assignedTo ? (await db.select({ name: users.name }).from(users).where(eq(users.id, c.assignedTo)).limit(1))[0]?.name : null;

  const open = invs.filter((i) => ["unpaid", "sent", "partially_paid", "overdue"].includes(i.status));
  const balance = open.reduce((s, i) => s + i.totalCents - i.paidCents - i.creditedCents, 0);
  const [{ lifetime }] = await db
    .select({ lifetime: sql<number>`coalesce(sum(${payments.amountCents}), 0)::int` })
    .from(payments)
    .where(and(eq(payments.customerId, c.id), inArray(payments.status, ["succeeded", "partially_refunded"])));
  const TZ = await orgTimezone(db, ctx.orgId);
  const canEdit = can(ctx, "customers.update");

  const tabs = [
    { key: "overview", label: "Overview" },
    { key: "vehicles", label: "Vehicles & properties", count: vehs.length + props.length },
    { key: "sales", label: "Estimates & jobs", count: ests.length + jbs.length },
    { key: "billing", label: "Invoices", count: invs.length },
    { key: "warranties", label: "Warranties", count: wars.length },
    { key: "timeline", label: "Timeline", count: acts.length },
    { key: "files", label: "Documents & photos", count: docs.length },
    ...(canEdit ? [{ key: "edit", label: "Edit" }] : []),
  ].map((t) => ({ ...t, href: `/admin/customers/${c.id}?tab=${t.key}` }));

  const locations = canEdit ? await getLocations(db, ctx.orgId, { activeOnly: true, ids: ctx.locationIds }) : [];
  const staff = canEdit ? await db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.orgId, ctx.orgId), eq(users.kind, "staff"))) : [];

  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {customerName(c)}
            <Badge>{titleCase(c.type)}</Badge>
            {c.isSample ? <Badge tone="warning">Sample</Badge> : null}
            {c.smsOptedOut ? <Badge tone="danger">SMS opted out</Badge> : null}
          </span>
        }
        description={
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            {c.email ? (
              <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1 hover:text-fg">
                <Mail className="size-3.5" aria-hidden /> {c.email}
              </a>
            ) : null}
            {c.phone ? (
              <a href={`tel:${c.phoneNormalized ?? c.phone}`} className="inline-flex items-center gap-1 hover:text-fg">
                <Phone className="size-3.5" aria-hidden /> {formatPhone(c.phone)}
              </a>
            ) : null}
            {fleet ? <Link href={`/admin/fleet/${fleet.id}`} className="hover:text-fg">Account: {fleet.name}</Link> : null}
          </span>
        }
        breadcrumbs={[{ label: "Customers", href: "/admin/customers" }, { label: customerName(c) }]}
        actions={
          <>
            {can(ctx, "estimates.create") ? (
              <LinkButton href={`/admin/estimates/new?customerId=${c.id}`} size="sm">
                <Plus className="size-4" aria-hidden /> Estimate
              </LinkButton>
            ) : null}
            {can(ctx, "calendar.create") ? (
              <LinkButton href={`/admin/calendar/new?customerId=${c.id}`} size="sm" variant="outline">
                Book appointment
              </LinkButton>
            ) : null}
            {can(ctx, "inbox.create") ? (
              <LinkButton href={`/admin/inbox?customerId=${c.id}`} size="sm" variant="outline">
                Message
              </LinkButton>
            ) : null}
            {can(ctx, ["customers.update", "customers.delete"]) ? <MergeDialog targetId={c.id} targetName={customerName(c)} /> : null}
          </>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Lifetime value" value={formatCents(lifetime)} hint="Payments received" />
        <Stat label="Outstanding" value={formatCents(balance)} hint={`${open.length} open invoice${open.length === 1 ? "" : "s"}`} />
        <Stat label="Jobs" value={jbs.length} hint={`${jbs.filter((j) => j.status === "delivered" || j.status === "closed").length} completed`} />
        <Stat label="Customer since" value={formatInTz(c.createdAt, TZ, "date")} hint={c.leadSource ? `via ${titleCase(c.leadSource)}` : undefined} />
      </div>

      <Tabs tabs={tabs} active={tab} />

      {tab === "overview" ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <Card>
              <CardHeader title="Profile" />
              <CardBody>
                <DefinitionList
                  items={[
                    { label: "Preferred contact", value: titleCase(c.preferredContact) },
                    { label: "Assigned to", value: assigned ?? "Unassigned" },
                    { label: "Billing address", value: [c.billingAddress.line1, c.billingAddress.city, c.billingAddress.state, c.billingAddress.postalCode].filter(Boolean).join(", ") || "—" },
                    { label: "Referral code", value: c.referralCode ?? "—" },
                    { label: "Tags", value: c.tags.length ? <span className="flex flex-wrap gap-1">{c.tags.map((t) => <Badge key={t}>{t}</Badge>)}</span> : "—" },
                    { label: "Notes", value: c.notes ?? "—" },
                  ]}
                />
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="Upcoming & recent appointments" />
              <DataTable
                className="rounded-none border-0"
                rows={appts}
                rowKey={(a) => a.id}
                empty={<p className="px-5 py-6 text-sm text-muted">No appointments.</p>}
                columns={[
                  { key: "when", header: "When", cell: (a) => formatInTz(a.startsAt, TZ) },
                  { key: "title", header: "Service", cell: (a) => a.title },
                  { key: "status", header: "Status", cell: (a) => <StatusBadge status={a.status} /> },
                ]}
              />
            </Card>
          </div>
          <div className="space-y-6">
            {canEdit ? (
              <Card>
                <CardHeader title="Add a note" />
                <CardBody>
                  <NoteForm customerId={c.id} />
                </CardBody>
              </Card>
            ) : null}
            <Card>
              <CardHeader title="Communication consent" description="Transactional messages are always allowed unless the customer opts out of SMS." />
              <CardBody>
                <ConsentForm customerId={c.id} marketingEmail={c.marketingEmailOptIn} marketingSms={c.marketingSmsOptIn} smsOptOut={c.smsOptedOut} disabled={!canEdit} />
              </CardBody>
            </Card>
            <Card>
              <CardHeader
                title="Conversations"
                actions={
                  can(ctx, "inbox.view") ? (
                    <LinkButton href={`/admin/inbox?customerId=${c.id}`} size="xs" variant="outline">
                      <MessagesSquare className="size-3.5" aria-hidden /> Open inbox
                    </LinkButton>
                  ) : null
                }
              />
              <CardBody className="py-2">
                {convs.length === 0 ? <p className="py-2 text-sm text-muted">No messages yet.</p> : null}
                <ul className="divide-y divide-border">
                  {convs.map((cv) => (
                    <li key={cv.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                      {can(ctx, "inbox.view") ? (
                        <Link href={`/admin/inbox?c=${cv.id}`} className="min-w-0 truncate font-medium hover:underline">
                          {cv.subject ?? "Conversation"}
                        </Link>
                      ) : (
                        <span className="min-w-0 truncate font-medium">{cv.subject ?? "Conversation"}</span>
                      )}
                      <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted">
                        {cv.unreadCount > 0 ? <Badge tone="brand">{cv.unreadCount} new</Badge> : null}
                        <StatusBadge status={cv.status} />
                        {relativeTime(cv.lastMessageAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="Referrals" description={c.referralCode ? `Referral code ${c.referralCode}` : undefined} />
              <CardBody className="space-y-3 text-sm">
                <p>
                  <span className="text-xs text-muted">Referred by</span>
                  <br />
                  {referredBy ? (
                    <Link href={`/admin/customers/${referredBy.id}`} className="font-medium hover:underline">
                      {customerName(referredBy)}
                    </Link>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </p>
                <div>
                  <p className="text-xs text-muted">Referrals made ({referralsMade.length})</p>
                  {referralsMade.length === 0 ? <p className="text-muted">None yet.</p> : null}
                  <ul className="mt-1 space-y-1">
                    {referralsMade.map(({ r, referred }) => (
                      <li key={r.id} className="flex items-center justify-between gap-2">
                        {referred ? (
                          <Link href={`/admin/customers/${referred.id}`} className="truncate hover:underline">
                            {customerName(referred)}
                          </Link>
                        ) : (
                          <span className="text-muted">Pending lead</span>
                        )}
                        <span className="flex items-center gap-1.5">
                          {r.rewardCents > 0 ? <span className="tabular text-xs text-muted">{formatCents(r.rewardCents)}</span> : null}
                          <StatusBadge status={r.status} />
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </CardBody>
            </Card>
          </div>
        </div>
      ) : null}

      {tab === "vehicles" ? (
        <div className="space-y-6">
          <Card>
            <CardHeader
              title="Vehicles"
              actions={
                canEdit ? (
                  <Dialog trigger={<><Plus className="size-4" aria-hidden /> Add vehicle</>} title="Add vehicle">
                    <VehicleForm customerId={c.id} classes={classes.map((k) => ({ id: k.id, name: k.name }))} />
                  </Dialog>
                ) : null
              }
            />
            <DataTable
              className="rounded-none border-0"
              rows={vehs}
              rowKey={(v) => v.id}
              rowHref={(v) => `/admin/vehicles/${v.id}`}
              empty={<p className="px-5 py-6 text-sm text-muted">No vehicles on file.</p>}
              columns={[
                { key: "v", header: "Vehicle", cell: (v) => <span className="font-medium">{vehicleLabel(v)}</span> },
                { key: "class", header: "Class", cell: (v) => classes.find((k) => k.id === v.vehicleClassId)?.name ?? "—" },
                { key: "color", header: "Color", cell: (v) => v.color ?? "—" },
                { key: "vin", header: "VIN / plate", cell: (v) => <span className="font-mono text-xs">{[v.vin, v.plate].filter(Boolean).join(" · ") || "—"}</span> },
                { key: "tint", header: "Existing tint", cell: (v) => v.existingTint ?? "—" },
              ]}
            />
          </Card>
          <Card>
            <CardHeader title="Properties" actions={canEdit ? <LinkButton href={`/admin/properties/new?customerId=${c.id}`} size="sm" variant="outline">Add property</LinkButton> : null} />
            <DataTable
              className="rounded-none border-0"
              rows={props}
              rowKey={(p) => p.id}
              rowHref={(p) => `/admin/properties/${p.id}`}
              empty={<p className="px-5 py-6 text-sm text-muted">No properties on file.</p>}
              columns={[
                { key: "n", header: "Property", cell: (p) => p.name },
                { key: "k", header: "Type", cell: (p) => titleCase(p.kind) },
                { key: "a", header: "Address", cell: (p) => [p.addressLine1, p.city, p.state].filter(Boolean).join(", ") },
              ]}
            />
          </Card>
        </div>
      ) : null}

      {tab === "sales" ? (
        <div className="space-y-6">
          <Card>
            <CardHeader title="Estimates" />
            <DataTable
              className="rounded-none border-0"
              rows={ests}
              rowKey={(e) => e.id}
              rowHref={(e) => `/admin/estimates/${e.id}`}
              empty={<p className="px-5 py-6 text-sm text-muted">No estimates.</p>}
              columns={[
                { key: "n", header: "Number", cell: (e) => e.number },
                { key: "t", header: "Title", cell: (e) => e.title },
                { key: "s", header: "Status", cell: (e) => <StatusBadge status={e.status} /> },
                { key: "tot", header: "Total", className: "tabular text-right", headerClassName: "text-right", cell: (e) => formatCents(e.totalCents) },
                { key: "d", header: "Created", cell: (e) => <span className="text-xs text-muted">{relativeTime(e.createdAt)}</span> },
              ]}
            />
          </Card>
          <Card>
            <CardHeader title="Jobs" />
            <DataTable
              className="rounded-none border-0"
              rows={jbs}
              rowKey={(j) => j.id}
              rowHref={(j) => `/admin/jobs/${j.id}`}
              empty={<p className="px-5 py-6 text-sm text-muted">No jobs.</p>}
              columns={[
                { key: "n", header: "Number", cell: (j) => j.number },
                { key: "t", header: "Title", cell: (j) => j.title },
                { key: "s", header: "Status", cell: (j) => <StatusBadge status={j.status} /> },
                { key: "d", header: "Scheduled", cell: (j) => (j.scheduledStart ? formatInTz(j.scheduledStart, TZ, "short") : "—") },
              ]}
            />
          </Card>
        </div>
      ) : null}

      {tab === "billing" ? (
        <Card>
          <CardHeader title="Invoices" />
          <DataTable
            className="rounded-none border-0"
            rows={invs}
            rowKey={(i) => i.id}
            rowHref={(i) => `/admin/invoices/${i.id}`}
            empty={<p className="px-5 py-6 text-sm text-muted">No invoices.</p>}
            columns={[
              { key: "n", header: "Number", cell: (i) => i.number },
              { key: "k", header: "Kind", cell: (i) => titleCase(i.kind) },
              { key: "s", header: "Status", cell: (i) => <StatusBadge status={i.status} /> },
              { key: "t", header: "Total", className: "tabular text-right", headerClassName: "text-right", cell: (i) => formatCents(i.totalCents) },
              { key: "b", header: "Balance", className: "tabular text-right", headerClassName: "text-right", cell: (i) => formatCents(Math.max(0, i.totalCents - i.paidCents - i.creditedCents)) },
              { key: "d", header: "Issued", cell: (i) => (i.issuedAt ? formatInTz(i.issuedAt, TZ, "date") : "Draft") },
            ]}
          />
        </Card>
      ) : null}

      {tab === "warranties" ? (
        <Card>
          <CardHeader title="Warranties" />
          <DataTable
            className="rounded-none border-0"
            rows={wars}
            rowKey={(w) => w.id}
            rowHref={(w) => `/admin/warranties/${w.id}`}
            empty={<p className="px-5 py-6 text-sm text-muted">No warranties.</p>}
            columns={[
              { key: "n", header: "Number", cell: (w) => w.number },
              { key: "f", header: "Film", cell: (w) => `${w.productSeries ?? "—"}${w.vlt ? ` ${w.vlt}%` : ""}` },
              { key: "d", header: "Installed", cell: (w) => w.installedOn },
              { key: "e", header: "Expires", cell: (w) => w.expiresOn ?? "Lifetime (per terms)" },
              { key: "s", header: "Status", cell: (w) => <StatusBadge status={w.status} /> },
            ]}
          />
        </Card>
      ) : null}

      {tab === "timeline" ? (
        <Card>
          <CardHeader title="Activity timeline" description="Every quote, booking, message, status change and note for this customer." />
          <CardBody>
            {acts.length === 0 ? <p className="text-sm text-muted">No activity yet.</p> : null}
            <ol className="relative space-y-4 border-l border-border pl-5">
              {acts.map(({ a, user }) => (
                <li key={a.id} className="relative">
                  <span className="absolute -left-[25px] top-1.5 size-2.5 rounded-full border-2 border-surface bg-brand" aria-hidden />
                  <p className="text-sm font-medium text-fg">{a.summary}</p>
                  {a.body ? <p className="mt-0.5 whitespace-pre-wrap text-sm text-muted">{a.body}</p> : null}
                  <p className="mt-0.5 text-xs text-faint">
                    {formatInTz(a.createdAt, TZ)} · {user ?? "System"}
                  </p>
                </li>
              ))}
            </ol>
          </CardBody>
        </Card>
      ) : null}

      {tab === "files" ? (
        <div className="space-y-6">
          {canEdit ? (
            <Card>
              <CardHeader title="Upload a document or photo" description="Agreements, tax-exempt certificates, ID for fleet pickups, before photos…" />
              <CardBody>
                <FileUploadForm customerId={c.id} />
              </CardBody>
            </Card>
          ) : null}
          <Card>
            <CardHeader title="Documents & photos" />
            {docs.length === 0 ? (
              <CardBody>
                <EmptyState icon={FileText} title="No files yet" description="Files attached to this customer appear here. Job photos live on each job." />
              </CardBody>
            ) : (
              <ul className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
                {docs.map(({ f, by }) => (
                  <li key={f.id} className="overflow-hidden rounded-lg border border-border">
                    <a href={`/api/files/${f.id}`} target="_blank" rel="noreferrer" className="block hover:bg-surface-2">
                      {f.mime.startsWith("image/") && f.mime !== "image/heic" ? (
                        <img src={`/api/files/${f.id}`} alt={f.caption ?? f.filename} className="h-36 w-full bg-surface-2 object-cover" />
                      ) : (
                        <span className="flex h-36 items-center justify-center bg-surface-2">
                          {f.kind === "photo" ? <ImageIcon className="size-8 text-faint" aria-hidden /> : <FileText className="size-8 text-faint" aria-hidden />}
                        </span>
                      )}
                      <span className="block px-3 py-2">
                        <span className="block truncate text-sm font-medium">{f.caption ?? f.filename}</span>
                        <span className="block text-xs text-muted">
                          {Math.max(1, Math.round(f.sizeBytes / 1024))} KB · {formatInTz(f.createdAt, TZ, "short")} · {by ?? "System"}
                        </span>
                        {f.visibility === "customer" ? <Badge tone="info" className="mt-1">Visible in portal</Badge> : null}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      ) : null}

      {tab === "edit" && canEdit ? (
        <Card className="max-w-3xl">
          <CardBody>
            <CustomerForm customer={c} locations={locations} staff={staff} />
          </CardBody>
        </Card>
      ) : null}
    </>
  );
}
