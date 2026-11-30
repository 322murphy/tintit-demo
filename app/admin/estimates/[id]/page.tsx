import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { Printer, History } from "lucide-react";
import { getDb } from "@/lib/db";
import { activities, estimates, fleetAccounts, invoices, jobs, leads, users } from "@/lib/db/schema";
import { requireStaff, can, canAccessLocation } from "@/lib/auth/session";
import { orgTimezone } from "@/lib/services/core";
import { estimateIsExpired, getEstimateFull } from "@/lib/services/estimates";
import { consentAllows } from "@/lib/services/messaging";
import { Alert, Badge, Card, CardBody, CardHeader, DefinitionList, EmptyState, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { EstimateOptionCard } from "@/components/crm/estimate-document";
import { ActivityTimeline } from "@/components/crm/timeline";
import { formatCents } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { customerName, formatPhone, titleCase, vehicleLabel, cn } from "@/lib/utils";
import { AcceptDialog, DeclineDialog, LinkDialog, ReviseDialog, SendDialog } from "./panels";

const isUuid = (s: string) => /^[0-9a-f-]{36}$/i.test(s);

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  if (!isUuid(id)) return { title: "Estimate" };
  const db = await getDb();
  const [e] = await db.select({ number: estimates.number }).from(estimates).where(eq(estimates.id, id)).limit(1);
  return { title: e ? `Estimate ${e.number}` : "Estimate" };
}

export default async function EstimatePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ v?: string }> }) {
  const ctx = await requireStaff("estimates.view");
  const { id } = await params;
  const { v } = await searchParams;
  if (!isUuid(id)) notFound();
  const db = await getDb();
  const [row] = await db.select().from(estimates).where(and(eq(estimates.id, id), eq(estimates.orgId, ctx.orgId))).limit(1);
  if (!row || !canAccessLocation(ctx, row.locationId)) notFound();
  const requestedV = v && /^\d+$/.test(v) ? Number(v) : undefined;
  const full = await getEstimateFull(db, ctx.orgId, id, requestedV && requestedV >= 1 && requestedV <= row.currentVersion ? requestedV : undefined);
  const { estimate: e, customer, vehicle, property, location } = full;
  const viewingCurrent = full.version === e.currentVersion;

  const [acts, job, depositInv, lead, fleet, creator, TZ] = await Promise.all([
    db.select({ a: activities, user: users.name }).from(activities).leftJoin(users, eq(users.id, activities.userId)).where(and(eq(activities.orgId, ctx.orgId), eq(activities.estimateId, e.id))).orderBy(desc(activities.createdAt)).limit(50),
    db.select().from(jobs).where(and(eq(jobs.estimateId, e.id), eq(jobs.orgId, ctx.orgId))).limit(1),
    db.select().from(invoices).where(and(eq(invoices.estimateId, e.id), eq(invoices.kind, "deposit"))).limit(1),
    e.leadId ? db.select().from(leads).where(eq(leads.id, e.leadId)).limit(1) : Promise.resolve([]),
    e.fleetAccountId ? db.select().from(fleetAccounts).where(eq(fleetAccounts.id, e.fleetAccountId)).limit(1) : Promise.resolve([]),
    e.createdBy ? db.select({ name: users.name }).from(users).where(eq(users.id, e.createdBy)).limit(1) : Promise.resolve([]),
    location?.timezone ? Promise.resolve(location.timezone) : orgTimezone(db, ctx.orgId),
  ]);

  const locked = ["accepted", "converted"].includes(e.status);
  const expired = estimateIsExpired(e);
  const canUpdate = can(ctx, "estimates.update");
  const showCosts = can(ctx, "financials.view");
  const smsConsent = consentAllows(customer, "sms", "transactional");
  const reviewReasons = (e.reviewReason ?? "").split(/(?<=\.)\s+/).filter(Boolean);
  const warnings = Array.isArray((e.input as { warnings?: unknown }).warnings) ? ((e.input as { warnings: string[] }).warnings ?? []) : [];
  const acceptBlocked = e.requiresReview ? "Needs review — revise pricing first." : expired ? "Expired — resend to refresh validity." : e.status === "declined" ? "Declined." : null;

  const editorOptions = full.options.map((o) => ({
    name: o.name,
    description: o.description,
    isRecommended: o.isRecommended,
    discountCents: -o.items.filter((i) => i.totalCents < 0).reduce((s, i) => s + i.totalCents, 0),
    items: o.items.filter((i) => i.totalCents >= 0).map((i) => ({ description: i.description, quantity: i.quantity, unitPriceCents: i.unitPriceCents, taxable: i.taxable })),
  }));

  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{e.number}</span>
            <StatusBadge status={e.status} />
            {expired && e.status !== "expired" ? <Badge>Expired</Badge> : null}
            {e.requiresReview && !locked ? <Badge tone="warning">Needs review</Badge> : null}
            <Badge>{titleCase(e.kind)}</Badge>
            {e.isSample ? <Badge tone="warning">Sample</Badge> : null}
          </span>
        }
        description={e.title}
        breadcrumbs={[{ label: "Estimates", href: "/admin/estimates" }, { label: e.number }]}
        actions={
          <>
            {canUpdate && !locked && e.status !== "declined" && !e.requiresReview && viewingCurrent ? <SendDialog id={e.id} email={customer.email} phone={customer.phoneNormalized ?? customer.phone} smsBlocked={smsConsent.ok ? null : smsConsent.reason} resend={Boolean(e.sentAt)} /> : null}
            <LinkDialog id={e.id} />
            {canUpdate && !locked && viewingCurrent ? <ReviseDialog id={e.id} version={e.currentVersion} options={editorOptions} taxRateBps={location?.taxRateBps ?? 0} canApprove={can(ctx, "estimates.approve")} /> : null}
            {canUpdate && !locked && !acceptBlocked && viewingCurrent ? (
              <AcceptDialog id={e.id} options={full.options.map((o) => ({ id: o.id, name: o.name, totalCents: o.totalCents, depositCents: o.depositCents, isRecommended: o.isRecommended }))} signerName={customerName(customer)} signerEmail={customer.email} />
            ) : null}
            {canUpdate && !locked && e.status !== "declined" ? <DeclineDialog id={e.id} /> : null}
            <LinkButton href={`/admin/estimates/${e.id}/print${viewingCurrent ? "" : `?v=${full.version}`}`} variant="outline" size="sm" target="_blank">
              <Printer className="size-4" aria-hidden /> Print
            </LinkButton>
          </>
        }
      />

      <div className="mb-6 space-y-3">
        {job[0] ? (
          <Alert tone="success" title={`Accepted${e.acceptedAt ? ` ${formatInTz(e.acceptedAt, TZ)}` : ""} — locked`}>
            Job{" "}
            <Link href={`/admin/jobs/${job[0].id}`} className="font-semibold underline">
              {job[0].number}
            </Link>{" "}
            ({titleCase(job[0].status)})
            {depositInv[0] ? (
              <>
                {" "}
                · Deposit invoice{" "}
                <Link href={`/admin/invoices/${depositInv[0].id}`} className="font-semibold underline">
                  {depositInv[0].number}
                </Link>{" "}
                ({titleCase(depositInv[0].status)})
              </>
            ) : null}
            . Changes after acceptance are made with a change order on the job.
          </Alert>
        ) : null}
        {e.requiresReview && !locked ? (
          <Alert tone="warning" title="Review required before this estimate can be sent">
            {reviewReasons.length ? (
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {reviewReasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            ) : (
              "Pricing needs a specialist's review."
            )}
            {canUpdate ? <p className="mt-1">Use Revise to set final pricing — saving a revision clears the review flag.</p> : null}
          </Alert>
        ) : null}
        {expired && !locked ? <Alert tone="warning">This estimate expired {e.validUntil ? formatInTz(e.validUntil, TZ, "date") : ""}. Resending refreshes its validity window.</Alert> : null}
        {warnings.length ? <Alert tone="info">{warnings.join(" ")}</Alert> : null}
        {!viewingCurrent ? (
          <Alert tone="brand" title={`Viewing version ${full.version} of ${e.currentVersion}`}>
            This is a historical version.{" "}
            <Link href={`/admin/estimates/${e.id}`} className="font-semibold underline">
              Back to the current version
            </Link>
          </Alert>
        ) : null}
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          {full.versions.length > 1 ? (
            <nav aria-label="Versions" className="flex flex-wrap items-center gap-1.5">
              <History className="size-4 text-faint" aria-hidden />
              {full.versions
                .slice()
                .reverse()
                .map((ver) => (
                  <Link
                    key={ver.id}
                    href={ver.version === e.currentVersion ? `/admin/estimates/${e.id}` : `/admin/estimates/${e.id}?v=${ver.version}`}
                    aria-current={ver.version === full.version ? "page" : undefined}
                    className={cn("rounded-full border px-3 py-1 text-xs", ver.version === full.version ? "border-brand bg-brand/15 font-semibold" : "border-border bg-surface text-muted hover:text-fg")}
                  >
                    v{ver.version}
                    {ver.version === e.currentVersion ? " · current" : ""}
                    {ver.lockedAt ? " · signed" : ""}
                  </Link>
                ))}
            </nav>
          ) : null}
          {full.options.length === 0 ? (
            <EmptyState title="No priced options" description={canUpdate ? "Use Revise to add options and line items." : "This estimate needs pricing by the shop."} />
          ) : (
            full.options.map((o) => (
              <div key={o.id} className={cn(e.selectedOptionId === o.id && "rounded-xl ring-2 ring-success")}>
                {e.selectedOptionId === o.id ? <p className="px-1 pb-1 text-xs font-semibold text-success">✓ Selected by customer</p> : null}
                <EstimateOptionCard o={o} showCosts={showCosts} />
              </div>
            ))
          )}
          {e.notesCustomer ? (
            <Card>
              <CardHeader title="Notes for the customer" />
              <CardBody>
                <p className="whitespace-pre-wrap text-sm">{e.notesCustomer}</p>
              </CardBody>
            </Card>
          ) : null}
          {e.notesInternal ? (
            <Card>
              <CardHeader title="Internal notes" description="Not shown to the customer" />
              <CardBody>
                <p className="whitespace-pre-wrap text-sm">{e.notesInternal}</p>
              </CardBody>
            </Card>
          ) : null}
          {e.terms ? (
            <Card>
              <CardHeader title="Terms" />
              <CardBody>
                <p className="whitespace-pre-wrap text-xs text-muted">{e.terms}</p>
              </CardBody>
            </Card>
          ) : null}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Summary" />
            <CardBody>
              <DefinitionList
                className="sm:grid-cols-1"
                items={[
                  {
                    label: "Customer",
                    value: (
                      <span>
                        <Link href={`/admin/customers/${customer.id}`} className="font-medium hover:underline">
                          {customerName(customer)}
                        </Link>
                        <span className="block text-xs text-muted">{[customer.email, formatPhone(customer.phone)].filter(Boolean).join(" · ")}</span>
                      </span>
                    ),
                  },
                  ...(vehicle ? [{ label: "Vehicle", value: <Link href={`/admin/vehicles/${vehicle.id}`} className="hover:underline">{vehicleLabel(vehicle)}</Link> }] : []),
                  ...(property ? [{ label: "Property", value: <Link href={`/admin/properties/${property.id}`} className="hover:underline">{property.name}</Link> }] : []),
                  ...(fleet[0] ? [{ label: "Account", value: <Link href={`/admin/fleet/${fleet[0].id}`} className="hover:underline">{fleet[0].name}</Link> }] : []),
                  ...(lead[0] ? [{ label: "Lead", value: <Link href={`/admin/leads/${lead[0].id}`} className="hover:underline">{lead[0].title}</Link> }] : []),
                  { label: "Location", value: location?.name ?? "—" },
                  { label: "Headline total", value: <span className="tabular font-semibold">{formatCents(e.totalCents)}</span> },
                  { label: "Deposit", value: formatCents(e.depositCents) },
                  { label: "Valid until", value: e.validUntil ? formatInTz(e.validUntil, TZ, "date") : "—" },
                  { label: "Source", value: `${titleCase(e.source)}${creator[0] ? ` · ${creator[0].name}` : ""}` },
                  { label: "Created", value: formatInTz(e.createdAt, TZ) },
                  { label: "Sent", value: e.sentAt ? formatInTz(e.sentAt, TZ) : "Not sent" },
                  { label: "Viewed", value: e.viewedAt ? formatInTz(e.viewedAt, TZ) : "—" },
                  ...(e.declinedAt ? [{ label: "Declined", value: formatInTz(e.declinedAt, TZ) }] : []),
                ]}
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Approvals" />
            <CardBody className="space-y-3">
              {full.approvals.length === 0 ? <p className="text-sm text-muted">Not approved yet.</p> : null}
              {full.approvals.map((a) => {
                const opt = full.options.find((o) => o.id === a.optionId);
                return (
                  <div key={a.id} className="rounded-lg border border-border p-3 text-sm">
                    <p className="font-semibold">{a.signerName}</p>
                    <p className="text-xs text-muted">
                      v{a.version}
                      {opt ? ` · ${opt.name}` : ""} · {formatInTz(a.acceptedAt, TZ)}
                    </p>
                    <p className="text-xs text-muted">
                      {a.signerEmail ?? "No email"} · IP {a.ip ?? "—"}
                      {a.userAgent?.startsWith("staff:") ? ` · entered by ${a.userAgent.slice(6)}` : ""}
                    </p>
                    {a.signatureKind === "drawn" && a.signatureData.startsWith("data:image/") ? (
                      <img src={a.signatureData} alt={`Signature of ${a.signerName}`} className="mt-2 h-16 w-auto rounded border border-border bg-white p-1" />
                    ) : (
                      <p className="mt-2 font-serif text-lg italic">{a.signatureData}</p>
                    )}
                  </div>
                );
              })}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Version history" />
            <CardBody>
              <ol className="space-y-2 text-sm">
                {full.versions.map((ver) => (
                  <li key={ver.id} className="flex items-start justify-between gap-2">
                    <span>
                      <Link href={ver.version === e.currentVersion ? `/admin/estimates/${e.id}` : `/admin/estimates/${e.id}?v=${ver.version}`} className={cn("font-medium hover:underline", ver.version === full.version && "text-fg underline")}>
                        v{ver.version}
                      </Link>{" "}
                      <span className="text-muted">{ver.reason ?? ""}</span>
                      <span className="block text-xs text-faint">{formatInTz(ver.createdAt, TZ, "short")}{ver.lockedAt ? " · signed & locked" : ""}</span>
                    </span>
                    <span className="tabular shrink-0">{formatCents(ver.totalCents)}</span>
                  </li>
                ))}
              </ol>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Activity" />
            <CardBody>
              <ActivityTimeline timezone={TZ} items={acts.map(({ a, user }) => ({ id: a.id, summary: a.summary, body: a.body, createdAt: a.createdAt, user }))} />
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
