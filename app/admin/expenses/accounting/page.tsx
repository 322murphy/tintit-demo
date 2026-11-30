import type { Metadata } from "next";
import { and, desc, eq, like } from "drizzle-orm";
import { Download, Link2Off } from "lucide-react";
import { getDb } from "@/lib/db";
import { auditLogs, integrationConfigs, users } from "@/lib/db/schema";
import { requireStaff } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { orgTimezone } from "@/lib/services/core";
import { resolvePeriod, PERIOD_PRESETS } from "@/lib/services/dashboard";
import { exportStatus, EXPORT_ENTITIES } from "@/lib/services/accounting-export";
import { Card, CardBody, CardHeader, PageHeader, Tabs, Badge, Alert, strParam } from "@/components/ui/primitives";
import { PeriodFilter } from "@/components/dashboard/period-filter";
import { buttonClass } from "@/components/ui/button";
import { formatInTz } from "@/lib/dates";

export const metadata: Metadata = { title: "Accounting export" };

export default async function AccountingExportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("financials.export");
  const params = await searchParams;
  const db = await getDb();
  const tz = await orgTimezone(db, ctx.orgId);
  const locs = await scopedLocationIds(ctx);
  const period = resolvePeriod(strParam(params.range) ?? "mtd", strParam(params.from), strParam(params.to), tz);
  const status = await exportStatus(db, ctx.orgId, period, tz, locs);
  const [qbo] = await db.select().from(integrationConfigs).where(and(eq(integrationConfigs.orgId, ctx.orgId), eq(integrationConfigs.provider, "quickbooks"))).limit(1);
  const history = await db
    .select({ a: auditLogs, by: users.name })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.userId))
    .where(and(eq(auditLogs.orgId, ctx.orgId), like(auditLogs.action, "accounting.export%")))
    .orderBy(desc(auditLogs.createdAt))
    .limit(10);
  const qboConnected = qbo?.status === "connected" && qbo.isEnabled;

  return (
    <>
      <PageHeader title="Expenses" description="Operating costs for profitability and accounting exports." breadcrumbs={[{ label: "Expenses", href: "/admin/expenses" }, { label: "Accounting export" }]} />
      <Tabs
        tabs={[
          { key: "expenses", label: "Expenses", href: "/admin/expenses" },
          { key: "categories", label: "Categories", href: "/admin/expenses?tab=categories" },
          { key: "accounting", label: "Accounting export", href: "/admin/expenses/accounting" },
        ]}
        active="accounting"
      />
      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="QuickBooks-friendly CSV exports" description="Download invoices, payments and expenses for a period. Exported rows are remembered so you never import the same record twice." />
          <CardBody>
            <p className="text-sm text-muted">
              Import the files in QuickBooks Online (Settings → Import data) or hand them to your bookkeeper. Amounts are in dollars, dates are MM/DD/YYYY in {tz}.
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="QuickBooks Online API" />
          <CardBody>
            {qboConnected ? (
              <Badge tone="success">Connected</Badge>
            ) : (
              <div className="flex items-start gap-3">
                <Link2Off className="mt-0.5 size-5 shrink-0 text-faint" aria-hidden />
                <div>
                  <p className="text-sm font-semibold">Not connected — integration-ready</p>
                  <p className="mt-1 text-xs text-muted">Direct sync needs QuickBooks OAuth credentials. Until then use the CSV exports; nothing is sent to QuickBooks automatically.</p>
                </div>
              </div>
            )}
          </CardBody>
        </Card>
      </div>

      <PeriodFilter path="/admin/expenses/accounting" presets={PERIOD_PRESETS} preset={period.preset} from={period.fromKey} to={period.toKey} />

      <div className="grid gap-4 lg:grid-cols-3">
        {EXPORT_ENTITIES.map((e) => {
          const s = status[e.key];
          return (
            <Card key={e.key}>
              <CardHeader title={e.label} description={e.description} />
              <CardBody>
                <dl className="mb-4 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-surface-2 p-2">
                    <dt className="text-[11px] uppercase tracking-wide text-muted">In period</dt>
                    <dd className="tabular text-lg font-semibold">{s.total}</dd>
                  </div>
                  <div className="rounded-lg bg-surface-2 p-2">
                    <dt className="text-[11px] uppercase tracking-wide text-muted">Already exported</dt>
                    <dd className="tabular text-lg font-semibold">{s.exported}</dd>
                  </div>
                  <div className="rounded-lg bg-brand/10 p-2">
                    <dt className="text-[11px] uppercase tracking-wide text-muted">New</dt>
                    <dd className="tabular text-lg font-semibold">{s.pending}</dd>
                  </div>
                </dl>
                <form action="/admin/expenses/accounting/export" method="post" className="space-y-3">
                  <input type="hidden" name="entity" value={e.key} />
                  <input type="hidden" name="range" value={period.preset} />
                  <input type="hidden" name="from" value={period.fromKey} />
                  <input type="hidden" name="to" value={period.toKey} />
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="include" value="1" className="size-4 accent-[var(--brand)]" />
                    Include previously exported
                  </label>
                  <button type="submit" className={buttonClass("primary", "sm", "w-full")} disabled={s.total === 0}>
                    <Download className="size-4" aria-hidden /> Download {e.label.toLowerCase()} CSV
                  </button>
                  {s.lastExportedAt ? <p className="text-xs text-faint">Last exported {formatInTz(s.lastExportedAt, tz)}</p> : null}
                  <p className="text-xs text-faint">Refresh this page after downloading to update the counts.</p>
                </form>
              </CardBody>
            </Card>
          );
        })}
      </div>

      <Card className="mt-6">
        <CardHeader title="Export history" />
        <CardBody>
          {history.length ? (
            <ul className="divide-y divide-border text-sm">
              {history.map(({ a, by }) => (
                <li key={a.id} className="flex justify-between gap-3 py-2">
                  <span>{a.summary}</span>
                  <span className="shrink-0 text-xs text-muted">
                    {formatInTz(a.createdAt, tz)} · {by ?? "—"}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No exports yet.</p>
          )}
        </CardBody>
      </Card>
      <Alert tone="info" className="mt-6">
        Operational exports — not audited financial statements. Review with your accountant before filing.
      </Alert>
    </>
  );
}
