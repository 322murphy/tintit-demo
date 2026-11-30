import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, sql } from "drizzle-orm";
import { Download } from "lucide-react";
import { getDb } from "@/lib/db";
import { chargebacks, checkoutSessions, customers, invoices, payments, webhookEvents } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { orgTimezone } from "@/lib/services/core";
import { resolvePeriod, PERIOD_PRESETS } from "@/lib/services/dashboard";
import { paymentProvider } from "@/lib/integrations/payments";
import { Card, CardHeader, DataTable, PageHeader, Pagination, StatusBadge, Tabs, Badge, Stat, Alert, EmptyState, pageParam, strParam, withParams } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { PeriodFilter } from "@/components/dashboard/period-filter";
import { formatCents } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { customerName, titleCase } from "@/lib/utils";
import { listPayments, paymentTotals, PAYMENT_METHODS, PAYMENT_PROVIDERS, PAYMENT_STATUSES } from "./query";
import { ChargebackForm, ResolveChargeback } from "./panels";

export const metadata: Metadata = { title: "Payments" };
const PAGE_SIZE = 30;

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("payments.view");
  const params = await searchParams;
  const db = await getDb();
  const tab = strParam(params.tab) ?? "payments";
  const TZ = await orgTimezone(db, ctx.orgId);
  const locs = await scopedLocationIds(ctx);
  const provider = paymentProvider();

  const tabs = [
    { key: "payments", label: "Payments", href: "/admin/payments" },
    { key: "chargebacks", label: "Chargebacks", href: "/admin/payments?tab=chargebacks" },
    { key: "reconciliation", label: "Provider events & reconciliation", href: "/admin/payments?tab=reconciliation" },
  ];

  const header = (
    <PageHeader
      title="Payments"
      description="Every verified payment, refund and dispute. Payments are only marked received after provider confirmation or a staff entry."
      actions={
        tab === "payments" && can(ctx, "payments.export") ? (
          <a className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 text-sm font-medium hover:bg-surface-2" href={withParams("/admin/payments/export", { page: undefined }, params)}>
            <Download className="size-4" aria-hidden /> Export CSV
          </a>
        ) : null
      }
    />
  );

  if (tab === "chargebacks") {
    const list = await db
      .select({ cb: chargebacks, p: payments, c: { firstName: customers.firstName, lastName: customers.lastName, companyName: customers.companyName, id: customers.id } })
      .from(chargebacks)
      .innerJoin(payments, eq(payments.id, chargebacks.paymentId))
      .innerJoin(customers, eq(customers.id, payments.customerId))
      .where(eq(chargebacks.orgId, ctx.orgId))
      .orderBy(desc(chargebacks.createdAt));
    const open = list.filter((r) => r.cb.status === "open");
    return (
      <>
        {header}
        <Tabs tabs={tabs} active={tab} />
        <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Open disputes" value={open.length} hint={formatCents(open.reduce((s, r) => s + r.cb.amountCents, 0))} />
          <Stat label="Won" value={list.filter((r) => r.cb.status === "won").length} />
          <Stat label="Lost" value={list.filter((r) => r.cb.status === "lost").length} hint={formatCents(list.filter((r) => r.cb.status === "lost").reduce((s, r) => s + r.cb.amountCents, 0))} />
          <Stat label="Total recorded" value={list.length} />
        </div>
        <p className="mb-3 text-sm text-muted">Record a chargeback from the payment row on the Payments tab. Stripe disputes should also be answered in the Stripe dashboard.</p>
        <DataTable
          rows={list}
          rowKey={(r) => r.cb.id}
          empty={<EmptyState title="No chargebacks" description="Disputed card payments you record will appear here so you can track the outcome." />}
          columns={[
            { key: "d", header: "Opened", cell: (r) => <span className="text-xs">{formatInTz(r.cb.createdAt, TZ)}</span> },
            { key: "c", header: "Customer", cell: (r) => <Link className="hover:underline" href={`/admin/customers/${r.c.id}`}>{customerName(r.c)}</Link> },
            { key: "p", header: "Payment", cell: (r) => <span className="text-xs text-muted">{formatCents(r.p.amountCents)} {titleCase(r.p.method)} · {formatInTz(r.p.receivedAt, TZ, "date")}</span> },
            { key: "r", header: "Reason", cell: (r) => <span className="text-sm">{r.cb.reason ?? "—"}{r.cb.providerRef ? <span className="ml-1 font-mono text-xs text-faint">{r.cb.providerRef}</span> : null}</span> },
            { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.cb.status === "open" ? "pending" : r.cb.status} label={titleCase(r.cb.status)} /> },
            { key: "a", header: "Amount", className: "tabular text-right", headerClassName: "text-right", cell: (r) => formatCents(r.cb.amountCents) },
            { key: "x", header: "", className: "text-right", cell: (r) => (r.cb.status === "open" && can(ctx, "payments.approve") ? <ResolveChargeback chargebackId={r.cb.id} /> : null) },
          ]}
        />
      </>
    );
  }

  if (tab === "reconciliation") {
    const events = await db
      .select()
      .from(webhookEvents)
      .where(and(sql`${webhookEvents.provider} in ('stripe','sandbox')`, sql`${webhookEvents.payload}::text like ${`%${ctx.orgId}%`}`))
      .orderBy(desc(webhookEvents.receivedAt))
      .limit(100);
    const sessions = await db
      .select({
        s: checkoutSessions,
        number: invoices.number,
        invoiceStatus: invoices.status,
        paymentId: sql<string | null>`(select p.id from payments p where p.idempotency_key = ${checkoutSessions.provider} || ':' || ${checkoutSessions.providerSessionId} limit 1)`,
      })
      .from(checkoutSessions)
      .innerJoin(invoices, eq(invoices.id, checkoutSessions.invoiceId))
      .where(eq(checkoutSessions.orgId, ctx.orgId))
      .orderBy(desc(checkoutSessions.createdAt))
      .limit(100);
    const mismatched = sessions.filter((s) => (s.s.status === "complete") !== Boolean(s.paymentId));
    return (
      <>
        {header}
        <Tabs tabs={tabs} active={tab} />
        <Alert tone={provider === "stripe" ? "success" : provider === "sandbox" ? "warning" : "info"} className="mb-6" title={provider === "stripe" ? "Stripe connected" : provider === "sandbox" ? "Demo payment sandbox active" : "Online payments not configured"}>
          {provider === "stripe"
            ? "Card payments are recorded only from signature-verified Stripe webhooks."
            : provider === "sandbox"
              ? "This demo environment uses a labeled sandbox that never moves money. Its signed events flow through the same idempotent handler as Stripe."
              : "Add Stripe keys in the environment to accept card payments online. Manual payments still work."}
        </Alert>
        <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Provider events" value={events.length} hint="most recent 100" />
          <Stat label="Failed events" value={events.filter((e) => e.status === "failed").length} />
          <Stat label="Checkout sessions" value={sessions.length} hint={`${sessions.filter((s) => s.s.status === "open").length} open`} />
          <Stat label="Needs review" value={mismatched.length} hint="session ≠ payment" />
        </div>
        <Card className="mb-6">
          <CardHeader title="Webhook events" description="Raw, verified provider events as received. Each is processed once (idempotent on provider + event id)." />
          <DataTable
            className="rounded-none border-0"
            rows={events}
            rowKey={(e) => e.id}
            empty={<p className="px-5 py-6 text-sm text-muted">No provider events received yet.</p>}
            columns={[
              { key: "r", header: "Received", cell: (e) => <span className="text-xs">{formatInTz(e.receivedAt, TZ)}</span> },
              { key: "p", header: "Provider", cell: (e) => titleCase(e.provider) },
              { key: "id", header: "Event ID", cell: (e) => <span className="font-mono text-xs">{e.eventId}</span> },
              { key: "t", header: "Type", cell: (e) => <span className="text-xs">{e.type}</span> },
              { key: "s", header: "Status", cell: (e) => <StatusBadge status={e.status === "processed" ? "succeeded" : e.status} label={titleCase(e.status)} /> },
              { key: "e", header: "Error", cell: (e) => <span className="text-xs text-danger">{e.error ?? ""}</span> },
              { key: "d", header: "Processed", cell: (e) => <span className="text-xs text-muted">{e.processedAt ? formatInTz(e.processedAt, TZ, "time") : "—"}</span> },
            ]}
          />
        </Card>
        <Card>
          <CardHeader title="Checkout sessions" description="Hosted checkout links created for invoices, and whether a verified payment was recorded for each." />
          <DataTable
            className="rounded-none border-0"
            rows={sessions}
            rowKey={(s) => s.s.id}
            empty={<p className="px-5 py-6 text-sm text-muted">No online checkouts started yet.</p>}
            columns={[
              { key: "c", header: "Created", cell: (s) => <span className="text-xs">{formatInTz(s.s.createdAt, TZ)}</span> },
              { key: "i", header: "Invoice", cell: (s) => <Link href={`/admin/invoices/${s.s.invoiceId}`} className="font-mono text-sm hover:underline">{s.number}</Link> },
              { key: "p", header: "Provider", cell: (s) => <span className="text-xs">{titleCase(s.s.provider)} · <span className="font-mono">{s.s.providerSessionId.slice(0, 18)}…</span></span> },
              { key: "a", header: "Amount", className: "tabular", cell: (s) => formatCents(s.s.amountCents) },
              { key: "s", header: "Session", cell: (s) => <StatusBadge status={s.s.status === "complete" ? "completed" : s.s.status} label={titleCase(s.s.status)} /> },
              { key: "v", header: "Verified payment", cell: (s) => (s.paymentId ? <Badge tone="success">Recorded</Badge> : s.s.status === "complete" ? <Badge tone="danger">Missing — review</Badge> : <span className="text-xs text-muted">—</span>) },
            ]}
          />
        </Card>
      </>
    );
  }

  const page = pageParam(params.page);
  const period = resolvePeriod(strParam(params.range) ?? "30d", strParam(params.from), strParam(params.to), TZ);
  const filters = { orgId: ctx.orgId, locationIds: locs, period, method: strParam(params.method), provider: strParam(params.provider), status: strParam(params.status), q: strParam(params.q) };
  const totals = await paymentTotals(db, filters);
  const list = await listPayments(db, filters, { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
  const canDispute = can(ctx, "payments.update");

  return (
    <>
      {header}
      <Tabs tabs={tabs} active={tab} />
      <PeriodFilter
        path="/admin/payments"
        presets={PERIOD_PRESETS}
        preset={period.preset}
        from={period.fromKey}
        to={period.toKey}
        extra={[
          { name: "method", label: "Method", value: filters.method, options: PAYMENT_METHODS.map((m) => ({ value: m, label: m === "terminal" ? "Card terminal" : titleCase(m) })) },
          { name: "provider", label: "Provider", value: filters.provider, options: PAYMENT_PROVIDERS.map((m) => ({ value: m, label: titleCase(m) })) },
          { name: "status", label: "Status", value: filters.status, options: PAYMENT_STATUSES.map((m) => ({ value: m, label: titleCase(m) })) },
        ]}
      />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Collected" value={formatCents(totals.grossCents)} hint={`${totals.count} payments · ${period.label}`} />
        <Stat label="Refunded" value={formatCents(totals.refundsCents)} hint="On these payments" />
        <Stat label="Processing fees" value={formatCents(totals.feesCents)} />
        <Stat label="Net" value={formatCents(totals.netCents)} hint="Collected − refunds − fees" />
      </div>
      <DataTable
        rows={list}
        rowKey={(r) => r.id}
        empty={<EmptyState title="No payments match" description="Try a wider date range or clear the filters." />}
        columns={[
          { key: "d", header: "Received", cell: (r) => <span className="tabular text-xs">{formatInTz(r.receivedAt, TZ, "short")}</span> },
          { key: "c", header: "Customer", cell: (r) => <Link className="hover:underline" href={`/admin/customers/${r.customerId}`}>{customerName(r.customer)}</Link> },
          { key: "i", header: "Invoice", cell: (r) => (r.invoiceId ? <Link className="font-mono text-sm hover:underline" href={`/admin/invoices/${r.invoiceId}`}>{r.invoiceNumber}</Link> : <span className="text-xs text-faint">Unallocated</span>) },
          {
            key: "m",
            header: "Method · provider",
            cell: (r) => (
              <span className="text-xs">
                {r.method === "terminal" ? "Card terminal" : titleCase(r.method)} · <span className="text-muted">{r.provider === "sandbox" ? "Sandbox (no money moved)" : titleCase(r.provider)}</span>
                {r.reference || r.providerRef ? <span className="block font-mono text-faint">{r.reference ?? r.providerRef}</span> : null}
              </span>
            ),
          },
          { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
          { key: "a", header: "Amount", className: "tabular text-right", headerClassName: "text-right", cell: (r) => formatCents(r.amountCents) },
          { key: "r", header: "Refunds", className: "tabular text-right", headerClassName: "text-right", cell: (r) => (r.refundedCents ? <span className="text-danger">−{formatCents(r.refundedCents)}</span> : <span className="text-faint">—</span>) },
          { key: "f", header: "Fees", className: "tabular text-right", headerClassName: "text-right", cell: (r) => (r.feeCents ? formatCents(r.feeCents) : <span className="text-faint">—</span>) },
          {
            key: "x",
            header: "",
            className: "text-right",
            cell: (r) =>
              canDispute && ["succeeded", "partially_refunded"].includes(r.status) && !r.openDispute ? (
                <Dialog trigger="Dispute" triggerSize="xs" triggerVariant="ghost" title="Record a chargeback" description={`${formatCents(r.amountCents)} ${titleCase(r.method)} payment from ${customerName(r.customer)}`}>
                  <ChargebackForm paymentId={r.id} amountCents={r.amountCents} />
                </Dialog>
              ) : null,
          },
        ]}
      />
      <Pagination path="/admin/payments" page={page} pageSize={PAGE_SIZE} total={totals.count} params={params} />
    </>
  );
}
