import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { getDb } from "@/lib/db";
import { requireStaff, can } from "@/lib/auth/session";
import { Card, CardBody, CardHeader, StatusBadge, Badge, Alert } from "@/components/ui/primitives";
import { MetricCard, SectionTitle } from "@/components/dashboard/metric-card";
import { HBarList } from "@/components/dashboard/hbar-list";
import { PeriodFilter } from "@/components/dashboard/period-filter";
import { resolveFilters } from "@/components/dashboard/filters";
import { RevenueChart } from "@/components/charts/revenue-chart";
import * as D from "@/lib/services/dashboard";
import { formatCents, percentLabel } from "@/lib/money";
import { formatInTz, relativeTime } from "@/lib/dates";
import { customerName, titleCase } from "@/lib/utils";
import { JOB_STATUS_LABELS } from "@/lib/services/jobs";
import type { JobStatus } from "@/lib/db/schema";

export const metadata: Metadata = { title: "Dashboard" };

const pct = (v: number | null) => (v === null ? "—" : `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`);
const hours = (m: number) => `${(m / 60).toFixed(m < 600 ? 1 : 0)} h`;

function greeting(tz: string) {
  const h = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: tz }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

function Widget({ title, description, href, linkLabel = "View all", children, className, flush }: { title: string; description?: string; href?: string; linkLabel?: string; children: React.ReactNode; className?: string; flush?: boolean }) {
  return (
    <Card className={className}>
      <CardHeader
        title={title}
        description={description}
        actions={
          href ? (
            <Link href={href} className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-fg">
              {linkLabel} <ArrowRight className="size-3" aria-hidden />
            </Link>
          ) : null
        }
      />
      {flush ? children : <CardBody>{children}</CardBody>}
    </Card>
  );
}

function Rows({ children, empty }: { children: React.ReactNode[]; empty: string }) {
  if (!children.length) return <p className="px-5 py-8 text-center text-sm text-muted">{empty}</p>;
  return <ul className="divide-y divide-border">{children}</ul>;
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (ctx.roleKey === "installer") redirect("/installer");
  if (!can(ctx, "dashboard.view")) redirect("/admin/forbidden");
  const params = await searchParams;
  const db = await getDb();
  const { tz, filters: f, period, locationOptions, locationParam, locationLabel } = await resolveFilters(db, ctx, params);

  const canMoney = can(ctx, "payments.view") || can(ctx, "financials.view");
  const canFin = can(ctx, "financials.view");
  const canInv = can(ctx, "invoices.view");
  const canLeads = can(ctx, "leads.view");
  const canEst = can(ctx, "estimates.view");
  const canJobs = can(ctx, "jobs.view");
  const canCal = can(ctx, "calendar.view");
  const canStock = can(ctx, "inventory.view");
  const canWarranty = can(ctx, "warranties.view");
  const canCustomers = can(ctx, "customers.view");
  const std = D.standardPeriods(tz);
  const [revToday, revWeek, revMonth, revYtd, revPeriod, revPrev, series] = canMoney
    ? await Promise.all([D.revenue(db, f, std.today), D.revenue(db, f, std.week), D.revenue(db, f, std.month), D.revenue(db, f, std.ytd), D.revenue(db, f, period), D.revenue(db, f, period.prev), D.revenueSeries(db, f, period)])
    : [null, null, null, null, null, null, null];

  const [leadsNow, leadsPrev, openEst, conv, convPrev, jobs, jobsPrev, outstanding, atv, estGp, actGp, cac, repeat, empUtil, bayUtil] = await Promise.all([
    D.newLeads(db, f, period),
    D.newLeads(db, f, period.prev),
    D.openEstimates(db, f),
    D.estimateConversion(db, f, period),
    D.estimateConversion(db, f, period.prev),
    D.jobCounts(db, f, period),
    D.jobCounts(db, f, period.prev),
    canInv ? D.outstandingInvoices(db, f) : null,
    canMoney ? D.averageTicket(db, f, period) : null,
    canFin ? D.estimatedGrossProfit(db, f, period) : null,
    canFin ? D.actualGrossProfit(db, f, period) : null,
    canFin ? D.acquisitionCost(db, f, period) : null,
    D.repeatCustomerRate(db, f),
    canJobs ? D.employeeUtilization(db, f, period) : null,
    canJobs ? D.bayUtilization(db, f, period) : null,
  ]);

  const [pipeline, appts, production, payments, estimates, overdue, stock, activity, services, films, sources, locations, staff, claims, employees] = await Promise.all([
    canLeads ? D.pipelineByStage(db, f) : [],
    canCal ? D.upcomingAppointments(db, f) : [],
    canJobs ? D.productionSummary(db, f) : [],
    can(ctx, "payments.view") ? D.recentPayments(db, f) : [],
    canEst ? D.outstandingEstimates(db, f) : [],
    canInv ? D.overdueInvoices(db, f) : [],
    canStock ? D.inventoryAlerts(db, f) : [],
    canCustomers ? D.recentActivity(db, f) : [],
    canEst ? D.topServices(db, f, period) : [],
    canEst ? D.topFilms(db, f, period) : [],
    canLeads ? D.leadSourcePerformance(db, f, period) : [],
    canMoney && f.locationIds?.length !== 1 ? D.locationComparison(db, f, period) : [],
    canFin ? D.employeePerformance(db, f, period) : [],
    canWarranty ? D.openWarrantyClaims(db, f) : { total: 0, items: [] },
    D.employeeOptions(db, ctx.orgId),
  ]);

  const def = D.METRIC_DEFINITIONS;
  const periodNote = `${period.label} · vs previous ${period.days} day${period.days === 1 ? "" : "s"}`;

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-fg sm:text-2xl">
            {greeting(tz)}, {ctx.name.split(" ")[0]}
          </h1>
          <p className="mt-1 text-sm text-muted">
            {formatInTz(new Date(), tz, "weekday")} · {locationLabel} · {period.label}
            {f.category ? ` · ${titleCase(f.category)}` : ""}
            {f.employeeId ? ` · ${employees.find((e) => e.value === f.employeeId)?.label ?? "Employee"}` : ""}
          </p>
        </div>
        <Badge tone="neutral">Live data · every figure links to its calculation</Badge>
      </div>

      <PeriodFilter
        path="/admin"
        presets={D.PERIOD_PRESETS}
        preset={period.preset}
        from={period.fromKey}
        to={period.toKey}
        locations={locationOptions}
        location={locationParam}
        extra={[
          { name: "category", label: "Service category", value: f.category ?? "", options: D.SERVICE_CATEGORIES },
          { name: "employee", label: "Employee", value: f.employeeId ?? "", options: employees },
        ]}
      />

      {canMoney && revToday && revWeek && revMonth && revYtd && revPeriod && revPrev ? (
        <>
          <SectionTitle hint="Cash basis — payments received net of refunds">Revenue</SectionTitle>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <MetricCard label="Today" value={formatCents(revToday.netCents)} sub={`${revToday.count} payment${revToday.count === 1 ? "" : "s"}`} definition={def.revenue} href={can(ctx, "payments.view") ? "/admin/payments?range=today" : undefined} />
            <MetricCard label="This week" value={formatCents(revWeek.netCents)} sub="Since Monday" definition={def.revenue} />
            <MetricCard label="Month to date" value={formatCents(revMonth.netCents)} sub={revMonth.refundsCents ? `${formatCents(revMonth.refundsCents)} refunded` : "No refunds"} definition={def.revenue} />
            <MetricCard label="Year to date" value={formatCents(revYtd.netCents)} sub={`${revYtd.count} payments`} definition={def.revenue} emphasis />
          </div>
        </>
      ) : null}

      <SectionTitle hint={periodNote}>Sales & operations</SectionTitle>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {canMoney && revPeriod && revPrev ? <MetricCard label="Revenue (period)" value={formatCents(revPeriod.netCents)} trend={D.trendDelta(revPeriod.netCents, revPrev.netCents)} sub={`prev ${formatCents(revPrev.netCents, { compact: true })}`} definition={def.revenue} emphasis /> : null}
        <MetricCard label="New leads" value={leadsNow} trend={D.trendDelta(leadsNow, leadsPrev)} sub={`prev ${leadsPrev}`} definition={def.newLeads} href={canLeads ? "/admin/leads" : undefined} />
        <MetricCard label="Open estimates" value={openEst.count} sub={`${formatCents(openEst.valueCents, { compact: true })} in play`} definition={def.openEstimates} href={canEst ? "/admin/estimates?status=sent" : undefined} />
        <MetricCard label="Accepted estimates" value={conv.acceptedInPeriod} trend={D.trendDelta(conv.acceptedInPeriod, convPrev.acceptedInPeriod)} sub={formatCents(conv.acceptedValueCents, { compact: true })} definition={def.acceptedEstimates} />
        <MetricCard label="Conversion rate" value={pct(conv.rate)} sub={`${conv.wonOfSent} of ${conv.sent} sent`} trend={conv.rate !== null && convPrev.rate !== null ? D.trendDelta(conv.rate, convPrev.rate) : null} definition={def.conversion} />
        <MetricCard label="Repeat customers" value={pct(repeat.rate)} sub={`${repeat.repeat} of ${repeat.total} customers`} definition={def.repeatRate} />
        <MetricCard label="Scheduled jobs" value={jobs.scheduled} sub="Booked, not yet checked in" definition={def.scheduledJobs} href={canJobs ? "/admin/jobs?status=scheduled" : undefined} />
        <MetricCard label="Jobs in progress" value={jobs.inProgress} sub="Check-in → QC" definition={def.inProgressJobs} href={canJobs ? "/admin/production" : undefined} />
        <MetricCard label="Completed jobs" value={jobs.completed} trend={D.trendDelta(jobs.completed, jobsPrev.completed)} sub={`prev ${jobsPrev.completed}`} definition={def.completedJobs} />
        {outstanding ? <MetricCard label="Outstanding invoices" value={formatCents(outstanding.balanceCents)} sub={<>{outstanding.count} open{outstanding.overdueCount ? <span className="text-danger"> · {outstanding.overdueCount} overdue</span> : null}</>} definition={def.outstanding} href="/admin/invoices?status=overdue" /> : null}
        {atv ? <MetricCard label="Avg transaction" value={atv.avgCents === null ? "—" : formatCents(atv.avgCents)} sub={`${atv.count} paid invoices`} definition={def.avgTicket} /> : null}
        {empUtil ? <MetricCard label="Installer utilization" value={pct(empUtil.rate)} sub={`${hours(empUtil.loggedMin)} of ${hours(empUtil.scheduledMin)}`} definition={def.employeeUtilization} /> : null}
        {bayUtil ? <MetricCard label="Bay utilization" value={pct(bayUtil.rate)} sub={`${hours(bayUtil.bookedMin)} of ${hours(bayUtil.openMin)} open`} definition={def.bayUtilization} /> : null}
      </div>

      {canFin && estGp && actGp && cac ? (
        <>
          <SectionTitle hint="Requires financial access">Profitability</SectionTitle>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <MetricCard
              label="Estimated gross profit"
              value={formatCents(estGp.gpCents)}
              sub={
                <>
                  {estGp.jobs} accepted · {estGp.marginBps === null ? "—" : percentLabel(estGp.marginBps)} est. margin
                  {estGp.missingMaterial ? <span className="text-warning"> · {estGp.missingMaterial} without material estimate</span> : null}
                </>
              }
              definition={`${def.estimatedGp} Average installer cost used: ${formatCents(estGp.avgHourlyCostCents)}/h.`}
            />
            <MetricCard label="Actual gross profit" value={formatCents(actGp.gpCents)} sub={`${actGp.jobs} completed jobs · ${formatCents(actGp.materialCents, { compact: true })} material · ${formatCents(actGp.laborCents, { compact: true })} labor`} definition={def.actualGp} emphasis />
            <MetricCard label="Gross margin" value={actGp.marginBps === null ? "—" : percentLabel(actGp.marginBps)} sub={`on ${formatCents(actGp.revenueCents, { compact: true })} pre-tax`} definition={def.grossMargin} />
            <MetricCard label="Customer acquisition cost" value={cac.cacCents === null ? <span className="text-base text-muted">Not enough data</span> : formatCents(cac.cacCents)} sub={`${formatCents(cac.marketingCents, { compact: true })} marketing · ${cac.newCustomers} new customers`} definition={def.cac} />
          </div>
        </>
      ) : null}

      <div className="mt-8 grid gap-4 xl:grid-cols-3">
        {canMoney && series ? (
          <Widget title="Revenue trend" description={`Net cash received per ${series.bucket} · dashed line = previous period`} className="xl:col-span-2" href={can(ctx, "reports.view") ? "/admin/reports/sales-by-period" : undefined} linkLabel="Report">
            <RevenueChart points={series.points} bucket={series.bucket} />
          </Widget>
        ) : null}
        {canLeads ? (
          <Widget title="Sales pipeline" description="Open leads by stage · count and value" href="/admin/leads" className={canMoney ? "" : "xl:col-span-3"}>
            <HBarList
              items={pipeline.filter((s) => s.count > 0).map((s) => ({ key: s.key, label: s.name, value: s.valueCents || s.count, display: s.count, secondary: formatCents(s.valueCents, { compact: true }) }))}
              empty="No open leads."
            />
          </Widget>
        ) : null}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {canCal ? (
          <Widget title="Upcoming appointments" description="Next 8 confirmed or pending" href="/admin/calendar" flush>
            <Rows empty="Nothing on the calendar.">
              {appts.map((a) => (
                <li key={a.id} className="flex items-start justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-fg">{a.title}</p>
                    <p className="truncate text-xs text-muted">
                      {customerName(a.customer)} · {a.location}
                      {a.technician ? ` · ${a.technician}` : ""}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="tabular text-xs font-medium text-fg">{formatInTz(a.startsAt, tz, "short")}</p>
                    <StatusBadge status={a.status} className="mt-1" />
                  </div>
                </li>
              ))}
            </Rows>
          </Widget>
        ) : null}
        {canJobs ? (
          <Widget title="Production summary" description="Active jobs by status" href="/admin/production">
            <HBarList items={production.sort((a, b) => b.count - a.count).map((s) => ({ key: s.status, label: JOB_STATUS_LABELS[s.status as JobStatus] ?? titleCase(s.status), value: s.count, display: s.count, href: `/admin/jobs?status=${s.status}` }))} empty="No active jobs." />
          </Widget>
        ) : null}
        {can(ctx, "payments.view") ? (
          <Widget title="Recent payments" href="/admin/payments" flush>
            <Rows empty="No payments yet.">
              {payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-fg">
                      {p.invoiceId ? (
                        <Link href={`/admin/invoices/${p.invoiceId}`} className="font-medium hover:underline">
                          {p.invoiceNumber}
                        </Link>
                      ) : (
                        "Unallocated"
                      )}{" "}
                      · {customerName(p.customer)}
                    </p>
                    <p className="text-xs text-muted">
                      {titleCase(p.method)} · {relativeTime(p.receivedAt)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="tabular text-sm font-semibold text-fg">{formatCents(p.amountCents)}</p>
                    {p.status !== "succeeded" ? <StatusBadge status={p.status} /> : null}
                  </div>
                </li>
              ))}
            </Rows>
          </Widget>
        ) : null}
        {canEst ? (
          <Widget title="Estimates awaiting a decision" description="Oldest sent first — follow these up" href="/admin/estimates?status=sent" flush>
            <Rows empty="No estimates are waiting.">
              {estimates.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                  <div className="min-w-0">
                    <Link href={`/admin/estimates/${e.id}`} className="block truncate text-sm font-medium text-fg hover:underline">
                      {e.number} · {customerName(e.customer)}
                    </Link>
                    <p className="text-xs text-muted">
                      Sent {relativeTime(e.sentAt)} {e.status === "viewed" ? "· viewed" : ""}
                    </p>
                  </div>
                  <span className="tabular text-sm font-medium">{formatCents(e.totalCents)}</span>
                </li>
              ))}
            </Rows>
          </Widget>
        ) : null}
        {canInv ? (
          <Widget title="Overdue invoices" description="Past due date with a balance" href="/admin/invoices?status=overdue" flush>
            <Rows empty="Nothing overdue. Nice.">
              {overdue.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                  <div className="min-w-0">
                    <Link href={`/admin/invoices/${i.id}`} className="block truncate text-sm font-medium text-fg hover:underline">
                      {i.number} · {customerName(i.customer)}
                    </Link>
                    <p className="text-xs text-danger">Due {relativeTime(i.dueAt)}</p>
                  </div>
                  <span className="tabular text-sm font-semibold text-fg">{formatCents(i.balanceCents)}</span>
                </li>
              ))}
            </Rows>
          </Widget>
        ) : null}
        {canStock ? (
          <Widget title="Inventory alerts" description="At or below reorder point" href="/admin/inventory" flush>
            <Rows empty="All stock above reorder points.">
              {stock.slice(0, 8).map((s) => (
                <li key={`${s.itemId}:${s.locationId}`} className="flex items-center justify-between gap-3 px-5 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-fg">{s.name}</p>
                    <p className="text-xs text-muted">
                      {s.location} · reorder at {s.reorderPoint} {s.unit}
                    </p>
                  </div>
                  <Badge tone={s.onHand <= 0 ? "danger" : "warning"}>
                    <span className="tabular">
                      {s.onHand.toFixed(s.unit === "ft" || s.unit === "oz" ? 1 : 0)} {s.unit}
                    </span>
                  </Badge>
                </li>
              ))}
            </Rows>
          </Widget>
        ) : null}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        {canEst ? (
          <Widget title="Top services" description="Accepted value by coverage / service in period">
            <HBarList items={services.map((s) => ({ key: s.key, label: s.label, value: s.revenueCents, display: formatCents(s.revenueCents, { compact: true }), secondary: `${s.estimates}×` }))} />
          </Widget>
        ) : null}
        {canEst ? (
          <Widget title="Top film products" description="Accepted option value (pre-tax) in period">
            <HBarList items={films.map((s) => ({ key: s.id, label: s.name, value: s.revenueCents, display: formatCents(s.revenueCents, { compact: true }), secondary: `${s.jobs} jobs` }))} />
          </Widget>
        ) : null}
        {canLeads ? (
          <Widget title="Lead sources" description="Leads created in period · won · won value" href={can(ctx, "reports.view") ? "/admin/reports/lead-sources" : undefined} linkLabel="Report" flush>
            {sources.length ? (
              <table className="w-full text-sm">
                <thead className="text-xs text-muted">
                  <tr className="border-b border-border">
                    <th className="px-5 py-2 text-left font-medium">Source</th>
                    <th className="px-2 py-2 text-right font-medium">Leads</th>
                    <th className="px-2 py-2 text-right font-medium">Won</th>
                    <th className="px-5 py-2 text-right font-medium">Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {sources.slice(0, 8).map((s) => (
                    <tr key={s.source}>
                      <td className="px-5 py-2">{titleCase(s.source)}</td>
                      <td className="tabular px-2 py-2 text-right">{s.leads}</td>
                      <td className="tabular px-2 py-2 text-right">{s.won}</td>
                      <td className="tabular px-5 py-2 text-right">{formatCents(s.wonValueCents, { compact: true })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="px-5 py-8 text-center text-sm text-muted">No leads in this period.</p>
            )}
          </Widget>
        ) : null}
      </div>

      {locations.length > 1 || staff.length ? (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          {locations.length > 1 ? (
            <Widget title="Location comparison" description="Net revenue, completed jobs and average ticket in period" flush>
              <table className="w-full text-sm">
                <thead className="text-xs text-muted">
                  <tr className="border-b border-border">
                    <th className="px-5 py-2 text-left font-medium">Location</th>
                    <th className="px-2 py-2 text-right font-medium">Revenue</th>
                    <th className="px-2 py-2 text-right font-medium">Jobs</th>
                    <th className="px-5 py-2 text-right font-medium">Avg ticket</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {locations.map((l) => (
                    <tr key={l.locationId}>
                      <td className="px-5 py-2.5 font-medium">{l.name}</td>
                      <td className="tabular px-2 py-2.5 text-right">{formatCents(l.revenueCents)}</td>
                      <td className="tabular px-2 py-2.5 text-right">{l.jobsCompleted}</td>
                      <td className="tabular px-5 py-2.5 text-right">{l.avgTicketCents === null ? "—" : formatCents(l.avgTicketCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Widget>
          ) : null}
          {staff.length ? (
            <Widget title="Employee performance" description="Completed jobs, logged labor and attributed pre-tax revenue in period" href={can(ctx, "reports.view") ? "/admin/reports/sales-by-employee" : undefined} linkLabel="Report" flush>
              <table className="w-full text-sm">
                <thead className="text-xs text-muted">
                  <tr className="border-b border-border">
                    <th className="px-5 py-2 text-left font-medium">Employee</th>
                    <th className="px-2 py-2 text-right font-medium">Jobs</th>
                    <th className="px-2 py-2 text-right font-medium">Labor</th>
                    <th className="px-5 py-2 text-right font-medium">Attributed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {staff.map((s) => (
                    <tr key={s.userId}>
                      <td className="px-5 py-2.5">
                        <Link href={`/admin/employees/${s.userId}`} className="font-medium hover:underline">
                          {s.name}
                        </Link>
                        <span className="ml-1.5 text-xs text-muted">{titleCase(s.roleKey)}</span>
                      </td>
                      <td className="tabular px-2 py-2.5 text-right">{s.jobsCompleted}</td>
                      <td className="tabular px-2 py-2.5 text-right">{s.laborMin ? hours(s.laborMin) : "—"}</td>
                      <td className="tabular px-5 py-2.5 text-right">{formatCents(s.attributedRevenueCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Widget>
          ) : null}
        </div>
      ) : null}

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        {canCustomers ? (
          <Widget title="Recent customer activity" className="lg:col-span-2" flush>
            <Rows empty="No activity yet.">
              {activity.map((a) => (
                <li key={a.id} className="flex items-start justify-between gap-3 px-5 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-fg">{a.summary}</p>
                    <p className="text-xs text-muted">
                      <Link href={`/admin/customers/${a.customerId}`} className="hover:underline">
                        {customerName(a.customer)}
                      </Link>{" "}
                      · {a.user ?? "System"}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-faint">{relativeTime(a.createdAt)}</span>
                </li>
              ))}
            </Rows>
          </Widget>
        ) : null}
        {canWarranty ? (
          <Widget title="Open warranty claims" description={`${claims.total} open`} href="/admin/warranties" flush>
            <Rows empty="No open claims.">
              {claims.items.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-fg">
                      {c.number} · {c.issueType}
                    </p>
                    <p className="text-xs text-muted">
                      {customerName(c.customer)} · opened {relativeTime(c.createdAt)}
                    </p>
                  </div>
                  <StatusBadge status={c.status} />
                </li>
              ))}
            </Rows>
          </Widget>
        ) : null}
      </div>

      {!canMoney ? (
        <Alert tone="info" className="mt-6">
          Financial figures (revenue, margins, payments) are hidden for your role. Ask an owner if you need access.
        </Alert>
      ) : null}
      <p className="mt-6 text-xs text-faint">Operational reporting from live records — not audited financial statements. Times shown in {tz}.</p>
    </>
  );
}
