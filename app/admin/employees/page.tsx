import type { Metadata } from "next";
import { Download, UserPlus } from "lucide-react";
import { getDb } from "@/lib/db";
import { requireStaff, can } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { orgTimezone } from "@/lib/services/core";
import { listEmployees } from "@/lib/services/employees";
import { resolvePeriod, PERIOD_PRESETS } from "@/lib/services/dashboard";
import { Card, CardBody, CardHeader, DataTable, PageHeader, Badge, StatusBadge, EmptyState, FilterBar, FilterSelect, strParam } from "@/components/ui/primitives";
import { LinkButton, buttonClass } from "@/components/ui/button";
import { relativeTime } from "@/lib/dates";
import { titleCase } from "@/lib/utils";

export const metadata: Metadata = { title: "Employees" };

export default async function EmployeesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("employees.view");
  const params = await searchParams;
  const db = await getDb();
  const tz = await orgTimezone(db, ctx.orgId);
  const q = strParam(params.q)?.toLowerCase();
  const status = strParam(params.status) ?? "active";
  const role = strParam(params.role);
  const all = await listEmployees(db, ctx.orgId, await scopedLocationIds(ctx));
  const list = all.filter((r) => (status === "all" ? true : status === "inactive" ? !r.u.isActive : r.u.isActive) && (!role || r.u.roleKey === role) && (!q || r.u.name.toLowerCase().includes(q) || r.u.email.includes(q) || (r.p?.title ?? "").toLowerCase().includes(q)));
  const canPayroll = can(ctx, "employees.export") || can(ctx, "financials.export");
  const payPeriod = resolvePeriod("mtd", undefined, undefined, tz);

  return (
    <>
      <PageHeader
        title="Employees"
        description="Staff accounts, roles and location access, working hours, time off, productivity and commissions."
        actions={
          can(ctx, "employees.create") ? (
            <LinkButton href="/admin/employees/new" size="sm">
              <UserPlus className="size-4" aria-hidden /> Add employee
            </LinkButton>
          ) : null
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">Active staff</p>
          <p className="tabular mt-1 text-2xl font-semibold">{all.filter((r) => r.u.isActive).length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">Installers</p>
          <p className="tabular mt-1 text-2xl font-semibold">{all.filter((r) => r.u.isActive && r.p?.isInstaller).length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">Signed in last 7 days</p>
          <p className="tabular mt-1 text-2xl font-semibold">{all.filter((r) => r.u.lastLoginAt && Date.now() - r.u.lastLoginAt.getTime() < 7 * 86400_000).length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">Inactive</p>
          <p className="tabular mt-1 text-2xl font-semibold">{all.filter((r) => !r.u.isActive).length}</p>
        </Card>
      </div>
      <FilterBar path="/admin/employees" params={params} searchPlaceholder="Name, email or title…">
        <FilterSelect name="role" label="Role" value={role} options={Array.from(new Set(all.map((r) => r.u.roleKey))).map((k) => ({ value: k, label: all.find((r) => r.u.roleKey === k)?.roleName ?? titleCase(k) }))} />
        <label className="text-xs text-muted">
          <span className="sr-only">Status</span>
          <select name="status" defaultValue={status} aria-label="Status" className="h-9 rounded-lg border border-border-strong bg-surface px-2 text-sm text-fg">
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="all">All</option>
          </select>
        </label>
      </FilterBar>
      <DataTable
        rows={list}
        rowKey={(r) => r.u.id}
        rowHref={(r) => `/admin/employees/${r.u.id}`}
        empty={<EmptyState title="No employees match" description="Add staff accounts so people can sign in with the right access." />}
        columns={[
          {
            key: "n",
            header: "Name",
            cell: (r) => (
              <span className="flex items-center gap-2">
                <span className="inline-block size-2.5 rounded-full" style={{ background: r.p?.color ?? "#999" }} aria-hidden />
                {r.u.name}
              </span>
            ),
          },
          { key: "r", header: "Role", cell: (r) => <Badge tone={r.u.roleKey === "owner" ? "brand" : "neutral"}>{r.roleName ?? titleCase(r.u.roleKey)}</Badge> },
          { key: "t", header: "Title", cell: (r) => <span className="text-sm text-muted">{r.p?.title ?? "—"}</span> },
          { key: "l", header: "Locations", cell: (r) => <span className="text-xs text-muted">{r.allLocations ? "All locations" : r.locations.map((l) => l.name).join(", ") || "—"}</span> },
          { key: "i", header: "Installer", cell: (r) => (r.p?.isInstaller ? <Badge tone="info">Installer</Badge> : <span className="text-xs text-faint">—</span>) },
          { key: "a", header: "Status", cell: (r) => <StatusBadge status={r.u.isActive ? "active" : "inactive"} /> },
          { key: "s", header: "Last sign-in", cell: (r) => <span className="text-xs text-muted">{r.u.lastLoginAt ? relativeTime(r.u.lastLoginAt) : "Never"}</span> },
        ]}
      />

      {canPayroll ? (
        <Card className="mt-8">
          <CardHeader title="Payroll preparation export" description="Hours logged and commissions for a period, per employee. Payroll preparation export only — no tax calculations; use compliant payroll software." />
          <CardBody>
            <form action="/admin/employees/payroll" method="get" className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-xs font-medium text-muted">
                Period
                <select name="range" defaultValue="mtd" className="h-9 rounded-lg border border-border-strong bg-surface px-2 text-sm text-fg">
                  {PERIOD_PRESETS.filter((p) => p.value !== "custom").map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                  <option value="custom">Custom (use dates)</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-muted">
                From
                <input type="date" name="from" defaultValue={payPeriod.fromKey} className="h-9 rounded-lg border border-border-strong bg-surface px-2 text-sm text-fg" />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-muted">
                To
                <input type="date" name="to" defaultValue={payPeriod.toKey} className="h-9 rounded-lg border border-border-strong bg-surface px-2 text-sm text-fg" />
              </label>
              <button type="submit" className={buttonClass("outline", "md")}>
                <Download className="size-4" aria-hidden /> Download CSV
              </button>
            </form>
            <p className="mt-2 text-xs text-faint">Calculate commissions on each employee’s Commission tab first so the export includes them.</p>
          </CardBody>
        </Card>
      ) : null}
    </>
  );
}
