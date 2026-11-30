import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Download, Info } from "lucide-react";
import { getDb } from "@/lib/db";
import { requireStaff, can } from "@/lib/auth/session";
import { Card, CardBody, CardHeader, PageHeader, Alert, EmptyState } from "@/components/ui/primitives";
import { PeriodFilter } from "@/components/dashboard/period-filter";
import { resolveFilters } from "@/components/dashboard/filters";
import { SimpleBarChart } from "@/components/charts/bar-chart";
import { getReport, type CellFormat, type ReportColumn, type ReportRow } from "@/lib/services/reports";
import { PERIOD_PRESETS, SERVICE_CATEGORIES, employeeOptions } from "@/lib/services/dashboard";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { SaveViewForm } from "../panels";

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }): Promise<Metadata> {
  const { key } = await params;
  return { title: getReport(key)?.title ?? "Report" };
}

function fmt(v: string | number | null | undefined, format?: CellFormat) {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "string") return v;
  switch (format) {
    case "money":
      return formatCents(v);
    case "percent":
      return `${(v * 100).toFixed(1)}%`;
    case "minutes":
      return `${(v / 60).toFixed(1)} h`;
    case "decimal":
      return v.toLocaleString("en-US", { maximumFractionDigits: 1 });
    case "number":
      return v.toLocaleString("en-US");
    default:
      return String(v);
  }
}

const numeric = (c: ReportColumn) => c.format && c.format !== "text" && c.format !== "date";

export default async function ReportPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("reports.view");
  const { key } = await params;
  const def = getReport(key);
  if (!def) notFound();
  if (!can(ctx, def.perm)) redirect("/admin/forbidden");
  const sp = await searchParams;
  const db = await getDb();
  const { filters, period, locationOptions, locationParam, locationLabel } = await resolveFilters(db, ctx, sp);
  const result = await def.run(db, filters, period);
  const employees = await employeeOptions(db, ctx.orgId);

  const query = new URLSearchParams();
  for (const k of ["range", "from", "to", "location", "category", "employee"]) {
    const v = sp[k];
    if (typeof v === "string" && v) query.set(k, v);
  }
  const qs = query.toString();
  const chartData = result.chart ? result.rows.slice(0, 24).map((r) => ({ label: String(r[result.chart!.labelKey] ?? ""), value: Number(r[result.chart!.valueKey] ?? 0) })) : [];

  const cell = (c: ReportColumn, r: ReportRow) => {
    const text = fmt(r[c.key], c.format);
    const href = c.href?.(r);
    return href ? (
      <Link href={href} className="font-medium hover:underline">
        {text}
      </Link>
    ) : (
      text
    );
  };

  return (
    <>
      <PageHeader
        title={def.title}
        description={`${def.description} · ${result.snapshot ? "Snapshot as of now" : period.label} · ${locationLabel}`}
        breadcrumbs={[{ label: "Reports", href: "/admin/reports" }, { label: def.title }]}
        actions={
          can(ctx, "reports.export") ? (
            <a href={`/admin/reports/${def.key}/export${qs ? `?${qs}` : ""}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 text-sm font-semibold hover:bg-surface-2">
              <Download className="size-4" aria-hidden /> Export CSV
            </a>
          ) : null
        }
      />
      <PeriodFilter
        path={`/admin/reports/${def.key}`}
        presets={PERIOD_PRESETS}
        preset={period.preset}
        from={period.fromKey}
        to={period.toKey}
        locations={locationOptions}
        location={locationParam}
        extra={[
          { name: "category", label: "Service category", value: filters.category ?? "", options: SERVICE_CATEGORIES },
          { name: "employee", label: "Employee", value: filters.employeeId ?? "", options: employees },
        ]}
      />
      {result.snapshot ? (
        <Alert tone="info" className="mb-4">
          This report is a point-in-time snapshot; the date range does not change it.
        </Alert>
      ) : null}

      {result.chart && chartData.length > 1 ? (
        <Card className="mb-6">
          <CardHeader title={result.chart.label} />
          <CardBody>
            <SimpleBarChart data={chartData} format={result.chart.format} label={result.chart.label} />
          </CardBody>
        </Card>
      ) : null}

      {result.notes?.length ? (
        <div className="mb-4 space-y-1">
          {result.notes.map((n) => (
            <p key={n} className="text-sm text-fg">
              {n}
            </p>
          ))}
        </div>
      ) : null}

      {result.rows.length ? (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface scroll-thin">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-border bg-surface-2 text-xs uppercase tracking-wide text-muted">
              <tr>
                {result.columns.map((c) => (
                  <th key={c.key} scope="col" className={cn("px-4 py-2.5 font-medium", numeric(c) && "text-right")}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {result.rows.map((r, i) => (
                <tr key={i} className="hover:bg-surface-2">
                  {result.columns.map((c) => (
                    <td key={c.key} className={cn("px-4 py-2.5", numeric(c) && "tabular text-right")}>
                      {cell(c, r)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            {result.totals ? (
              <tfoot className="border-t-2 border-border-strong bg-surface-2 font-semibold">
                <tr>
                  {result.columns.map((c) => (
                    <td key={c.key} className={cn("px-4 py-2.5", numeric(c) && "tabular text-right")}>
                      {result.totals![c.key] === null || result.totals![c.key] === undefined ? "" : fmt(result.totals![c.key], c.format)}
                    </td>
                  ))}
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      ) : (
        <EmptyState title="No data for these filters" description="Try a wider date range, another location, or clear the category/employee filters." />
      )}

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title={<span className="inline-flex items-center gap-1.5"><Info className="size-4" aria-hidden /> How this is calculated</span>} />
          <CardBody>
            <p className="text-sm leading-relaxed text-muted">{def.definition}</p>
            <p className="mt-3 text-xs text-faint">
              Period: {period.fromKey} to {period.toKey} ({filters.tz}). Category filter applies via the linked job/estimate/lead; employee filter = assigned installer, estimate creator or lead owner.
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Save this view" />
          <CardBody>
            <SaveViewForm reportKey={def.key} query={qs} defaultName={`${def.title} · ${period.label}`} />
          </CardBody>
        </Card>
      </div>
      <p className="mt-6 text-xs text-faint">Operational reporting — not audited financial statements.</p>
    </>
  );
}
