import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { auditLogs, commissionRecords, employeeProfiles, jobs, locationMemberships, roles, timeOffRequests, users } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { getLocations, orgTimezone } from "@/lib/services/core";
import { canGrantRole, staffRoles, timeSummary } from "@/lib/services/employees";
import { employeePerformance, resolvePeriod, PERIOD_PRESETS } from "@/lib/services/dashboard";
import { Card, CardBody, CardHeader, PageHeader, Tabs, Badge, StatusBadge, Stat, Alert, DataTable, strParam } from "@/components/ui/primitives";
import { PeriodFilter } from "@/components/dashboard/period-filter";
import { formatCents } from "@/lib/money";
import { formatInTz, relativeTime, zonedDateKey } from "@/lib/dates";
import { titleCase } from "@/lib/utils";
import { AccessForm, ApproveCommissionsForm, CalculateCommissionsForm, CertificationForm, CommissionRulesForm, DecideTimeOff, HoursForm, ProfileForm, RemoveCertification, ResetPasswordForm, TimeOffForm } from "../panels";

export const metadata: Metadata = { title: "Employee" };

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default async function EmployeePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("employees.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const sp = await searchParams;
  const tab = strParam(sp.tab) ?? "profile";
  const db = await getDb();
  const [row] = await db
    .select({ u: users, p: employeeProfiles, role: roles })
    .from(users)
    .leftJoin(employeeProfiles, eq(employeeProfiles.userId, users.id))
    .leftJoin(roles, and(eq(roles.orgId, users.orgId), eq(roles.key, users.roleKey)))
    .where(and(eq(users.id, id), eq(users.orgId, ctx.orgId), eq(users.kind, "staff")))
    .limit(1);
  if (!row) notFound();
  const mem = await db.select().from(locationMemberships).where(eq(locationMemberships.userId, id));
  const scoped = await scopedLocationIds(ctx);
  if (ctx.locationIds !== null && !row.role?.allLocations && !mem.some((m) => ctx.locationIds!.includes(m.locationId)) && id !== ctx.userId) notFound();
  const tz = await orgTimezone(db, ctx.orgId);
  const allLocations = await getLocations(db, ctx.orgId, { activeOnly: true });
  const myLocations = allLocations.filter((l) => ctx.locationIds === null || ctx.locationIds.includes(l.id));
  const canEdit = can(ctx, "employees.update");
  const canFin = can(ctx, "financials.view");
  const canApprove = can(ctx, ["employees.update", "employees.approve"]);
  const u = row.u;
  const p = row.p;
  const roleList = await staffRoles(db, ctx.orgId);
  const grantable = canGrantRole(ctx, row.role ?? { permissions: ["*"] });

  const tabs = [
    { key: "profile", label: "Profile" },
    { key: "access", label: "Account & access" },
    { key: "hours", label: "Working hours" },
    { key: "timeoff", label: "Time off" },
    { key: "productivity", label: "Time & productivity" },
    ...(canFin ? [{ key: "commission", label: "Commission" }] : []),
  ].map((t) => ({ ...t, href: `/admin/employees/${id}?tab=${t.key}` }));

  const period = resolvePeriod(strParam(sp.range) ?? "30d", strParam(sp.from), strParam(sp.to), tz);

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Employees", href: "/admin/employees" }, { label: u.name }]}
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="inline-block size-3 rounded-full" style={{ background: p?.color ?? "#999" }} aria-hidden />
            {u.name}
            <Badge tone={u.roleKey === "owner" ? "brand" : "neutral"}>{row.role?.name ?? titleCase(u.roleKey)}</Badge>
            {p?.isInstaller ? <Badge tone="info">Installer</Badge> : null}
            <StatusBadge status={u.isActive ? "active" : "inactive"} />
          </span>
        }
        description={`${p?.title ?? "—"} · ${u.email}${u.phone ? ` · ${u.phone}` : ""} · last sign-in ${u.lastLoginAt ? relativeTime(u.lastLoginAt) : "never"}`}
      />
      <Tabs tabs={tabs} active={tab} />

      {tab === "profile" ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader title="Profile" />
            <CardBody>
              {canEdit && p ? (
                <ProfileForm userId={id} canCost={canFin} p={{ name: u.name, phone: u.phone, title: p.title, department: p.department, employmentType: p.employmentType, hireDate: p.hireDate, hourlyCostCents: p.hourlyCostCents, skills: p.skills, color: p.color, isInstaller: p.isInstaller, notes: p.notes }} />
              ) : (
                <dl className="grid gap-3 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-muted">Department</dt>
                    <dd>{p?.department ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Employment</dt>
                    <dd>{titleCase(p?.employmentType ?? "—")}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Hire date</dt>
                    <dd>{p?.hireDate ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Skills</dt>
                    <dd>{p?.skills.join(", ") || "—"}</dd>
                  </div>
                  {canFin ? (
                    <div>
                      <dt className="text-xs text-muted">Hourly cost</dt>
                      <dd>{formatCents(p?.hourlyCostCents ?? 0)}</dd>
                    </div>
                  ) : null}
                </dl>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Certifications" description="Record only credentials you’ve verified." />
            <CardBody className="space-y-4">
              {p?.certifications.length ? (
                <ul className="divide-y divide-border">
                  {p.certifications.map((c, i) => (
                    <li key={`${c.name}-${i}`} className="flex items-start justify-between gap-2 py-2 text-sm">
                      <div>
                        <p className={c.name === "Add verified certifications here" ? "italic text-faint" : "font-medium"}>{c.name}</p>
                        <p className="text-xs text-muted">
                          {[c.issuer, c.expiresOn ? `expires ${c.expiresOn}` : null].filter(Boolean).join(" · ") || "—"}
                          {c.expiresOn && c.expiresOn < zonedDateKey(new Date(), tz) ? <Badge tone="danger" className="ml-1">Expired</Badge> : null}
                        </p>
                      </div>
                      {canEdit ? <RemoveCertification userId={id} index={i} /> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">None recorded.</p>
              )}
              {canEdit ? <CertificationForm userId={id} /> : null}
            </CardBody>
          </Card>
        </div>
      ) : null}

      {tab === "access" ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader title="Role & locations" description={row.role?.description ?? undefined} />
            <CardBody>
              {canEdit && grantable ? (
                <AccessForm
                  userId={id}
                  roleKey={u.roleKey}
                  isActive={u.isActive}
                  selected={mem.map((m) => m.locationId)}
                  roles={roleList.map((r) => ({ key: r.key, name: r.name, allowed: canGrantRole(ctx, r) }))}
                  locations={myLocations.map((l) => ({ id: l.id, name: l.name }))}
                  self={id === ctx.userId}
                />
              ) : (
                <Alert tone="info">{canEdit ? "This person has more access than you, so only someone with equal or greater access can change it." : "You can view but not change access."}</Alert>
              )}
              {!row.role?.allLocations ? null : <p className="mt-4 text-xs text-muted">{row.role?.name} has access to all locations.</p>}
              {scoped && scoped.length < allLocations.length ? <p className="mt-2 text-xs text-faint">Only your locations are shown; memberships at other locations are kept.</p> : null}
            </CardBody>
          </Card>
          <div className="space-y-6">
            {canEdit && grantable ? (
              <Card>
                <CardHeader title="Password" />
                <CardBody>
                  <ResetPasswordForm userId={id} name={u.name} />
                </CardBody>
              </Card>
            ) : null}
            <Card>
              <CardHeader title="Security" />
              <CardBody className="space-y-2 text-sm">
                <p>
                  MFA: <span className="text-muted">Optional TOTP is integration-ready but not yet enabled.</span>
                </p>
                <p>
                  Session version: <span className="tabular text-muted">{u.sessionVersion}</span>
                </p>
                <p>
                  Created: <span className="text-muted">{formatInTz(u.createdAt, tz, "date")}</span>
                </p>
              </CardBody>
            </Card>
            <AccessHistory orgId={ctx.orgId} userId={id} tz={tz} />
          </div>
        </div>
      ) : null}

      {tab === "hours" ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader title="Weekly working hours" description={p?.isInstaller ? "Online booking only offers times when an installer is working, not on approved time off, and free." : "Used for utilization and scheduling."} />
            <CardBody>
              {canEdit ? (
                <HoursForm userId={id} hours={p?.workingHours ?? {}} />
              ) : (
                <ul className="space-y-1 text-sm">
                  {WEEKDAYS.map((d, i) => {
                    const h = p?.workingHours[String(i)];
                    return (
                      <li key={d}>
                        <span className="inline-block w-12 font-medium">{d}</span> {h ? `${h.open} – ${h.close}` : <span className="text-faint">Off</span>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Weekly total" />
            <CardBody>
              <p className="tabular text-2xl font-semibold">
                {(
                  Object.values(p?.workingHours ?? {}).reduce((s, h) => {
                    if (!h) return s;
                    const [oh, om] = h.open.split(":").map(Number);
                    const [ch, cm] = h.close.split(":").map(Number);
                    return s + (ch * 60 + cm - (oh * 60 + om));
                  }, 0) / 60
                ).toFixed(1)}{" "}
                h
              </p>
              <p className="text-xs text-muted">Scheduled per week</p>
            </CardBody>
          </Card>
        </div>
      ) : null}

      {tab === "timeoff" ? <TimeOffTab orgId={ctx.orgId} userId={id} tz={tz} canEdit={canEdit} canApprove={canApprove} selfId={ctx.userId} isOwner={ctx.permissions.includes("*")} /> : null}

      {tab === "productivity" ? (
        <ProductivityTab orgId={ctx.orgId} userId={id} tz={tz} period={period} canFin={canFin} locationIds={scoped} />
      ) : null}

      {tab === "commission" && canFin ? (
        <div className="space-y-6">
          <PeriodFilter path={`/admin/employees/${id}`} presets={PERIOD_PRESETS} preset={period.preset} from={period.fromKey} to={period.toKey} hidden={{ tab: "commission" }} />
          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader title="Commission rules" description="Rates apply to pre-tax job price. Records are created per completed job when you calculate." />
              <CardBody>{canEdit && p ? <CommissionRulesForm userId={id} rules={p.commission} /> : <p className="text-sm text-muted">Sales {(p?.commission.salesBps ?? 0) / 100}% · install {(p?.commission.installBps ?? 0) / 100}% · flat {formatCents(p?.commission.flatPerJobCents ?? 0)}</p>}</CardBody>
            </Card>
            <Card>
              <CardHeader title="Calculate" description={`${period.label} · jobs completed ${period.fromKey} → ${period.toKey}`} />
              <CardBody>
                {canEdit ? <CalculateCommissionsForm userId={id} range={period.preset} from={period.fromKey} to={period.toKey} /> : null}
                <p className="mt-2 text-xs text-muted">Safe to run repeatedly — existing records for the same job and type are skipped.</p>
              </CardBody>
            </Card>
          </div>
          <CommissionList orgId={ctx.orgId} userId={id} tz={tz} canApprove={can(ctx, ["employees.approve", "financials.view"])} />
        </div>
      ) : null}
    </>
  );
}

async function AccessHistory({ orgId, userId, tz }: { orgId: string; userId: string; tz: string }) {
  const db = await getDb();
  const list = await db.select({ a: auditLogs, by: users.name }).from(auditLogs).leftJoin(users, eq(users.id, auditLogs.userId)).where(and(eq(auditLogs.orgId, orgId), eq(auditLogs.entityType, "user"), eq(auditLogs.entityId, userId))).orderBy(desc(auditLogs.createdAt)).limit(10);
  return (
    <Card>
      <CardHeader title="Audit trail" />
      <CardBody>
        {list.length ? (
          <ul className="space-y-2 text-sm">
            {list.map(({ a, by }) => (
              <li key={a.id}>
                <p>{a.summary}</p>
                <p className="text-xs text-faint">
                  {formatInTz(a.createdAt, tz)} · {by ?? "System"}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No changes recorded.</p>
        )}
      </CardBody>
    </Card>
  );
}

async function TimeOffTab({ orgId, userId, tz, canEdit, canApprove, selfId, isOwner }: { orgId: string; userId: string; tz: string; canEdit: boolean; canApprove: boolean; selfId: string; isOwner: boolean }) {
  const db = await getDb();
  const list = await db.select({ t: timeOffRequests, by: users.name }).from(timeOffRequests).leftJoin(users, eq(users.id, timeOffRequests.decidedBy)).where(and(eq(timeOffRequests.orgId, orgId), eq(timeOffRequests.userId, userId))).orderBy(desc(timeOffRequests.startsAt)).limit(50);
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader title="Time off" description="Approved time off automatically blocks online booking and staff scheduling for this person." />
        <DataTable
          className="rounded-none border-0"
          rows={list}
          rowKey={(r) => r.t.id}
          empty={<p className="px-5 py-6 text-sm text-muted">No time off recorded.</p>}
          columns={[
            { key: "f", header: "From", cell: (r) => formatInTz(r.t.startsAt, tz, "short") },
            { key: "t", header: "To", cell: (r) => formatInTz(r.t.endsAt, tz, "short") },
            { key: "r", header: "Reason", cell: (r) => <span className="text-sm text-muted">{r.t.reason ?? "—"}</span> },
            { key: "s", header: "Status", cell: (r) => <span className="flex flex-col gap-0.5"><StatusBadge status={r.t.status === "denied" ? "declined" : r.t.status} label={titleCase(r.t.status)} />{r.by ? <span className="text-[11px] text-faint">by {r.by}</span> : null}</span> },
            { key: "a", header: "", className: "text-right", cell: (r) => (r.t.status === "pending" && canApprove && (r.t.userId !== selfId || isOwner) ? <DecideTimeOff id={r.t.id} userId={userId} /> : null) },
          ]}
        />
      </Card>
      {canEdit ? (
        <Card>
          <CardHeader title="Add time off" />
          <CardBody>
            <TimeOffForm userId={userId} canApprove={canApprove} today={zonedDateKey(new Date(), tz)} />
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}

async function ProductivityTab({ orgId, userId, tz, period, canFin, locationIds }: { orgId: string; userId: string; tz: string; period: ReturnType<typeof resolvePeriod>; canFin: boolean; locationIds: string[] | null }) {
  const db = await getDb();
  const [entries, perf] = await Promise.all([timeSummary(db, orgId, userId, period), employeePerformance(db, { orgId, locationIds, category: null, employeeId: userId, tz }, period)]);
  const me = perf[0];
  const total = entries.reduce((s, e) => s + (e.minutes ?? 0), 0);
  return (
    <div className="space-y-6">
      <PeriodFilter path={`/admin/employees/${userId}`} presets={PERIOD_PRESETS} preset={period.preset} from={period.fromKey} to={period.toKey} hidden={{ tab: "productivity" }} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Time logged" value={`${(total / 60).toFixed(1)} h`} hint={`${entries.length} entries`} />
        <Stat label="Jobs completed" value={me?.jobsCompleted ?? 0} hint="Assigned jobs" />
        <Stat label="Estimates won" value={me?.estimatesWon ?? 0} hint="Created & accepted" />
        {canFin ? <Stat label="Attributed revenue" value={formatCents(me?.attributedRevenueCents ?? 0)} hint="Pre-tax, completed jobs" /> : <Stat label="Avg per job" value={me?.jobsCompleted ? `${(total / 60 / me.jobsCompleted).toFixed(1)} h` : "—"} />}
      </div>
      <Card>
        <CardHeader title="Time entries" />
        <DataTable
          className="rounded-none border-0"
          rows={entries}
          rowKey={(e) => e.id}
          empty={<p className="px-5 py-6 text-sm text-muted">No time logged in this period.</p>}
          columns={[
            { key: "d", header: "Started", cell: (e) => formatInTz(e.startedAt, tz, "short") },
            { key: "j", header: "Job", cell: (e) => (e.jobId ? <Link href={`/admin/jobs/${e.jobId}`} className="hover:underline">{e.jobNumber} · <span className="text-muted">{e.jobTitle}</span></Link> : "—") },
            { key: "n", header: "Note", cell: (e) => <span className="text-xs text-muted">{e.note ?? ""}</span> },
            { key: "m", header: "Duration", className: "tabular text-right", headerClassName: "text-right", cell: (e) => (e.minutes === null ? <Badge tone="info">Running</Badge> : `${(e.minutes / 60).toFixed(2)} h`) },
          ]}
        />
      </Card>
    </div>
  );
}

async function CommissionList({ orgId, userId, tz, canApprove }: { orgId: string; userId: string; tz: string; canApprove: boolean }) {
  const db = await getDb();
  const list = await db.select({ c: commissionRecords, job: jobs.number, completedAt: jobs.completedAt }).from(commissionRecords).leftJoin(jobs, eq(jobs.id, commissionRecords.jobId)).where(and(eq(commissionRecords.orgId, orgId), eq(commissionRecords.userId, userId))).orderBy(desc(commissionRecords.createdAt)).limit(200);
  const pending = list.filter((r) => r.c.status === "pending");
  const pendingIds = pending.map((r) => r.c.id);
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader title="Commission records" description={`${formatCents(pending.reduce((s, r) => s + r.c.amountCents, 0))} pending · ${formatCents(list.filter((r) => r.c.status !== "pending").reduce((s, r) => s + r.c.amountCents, 0))} approved/exported`} />
        <DataTable
          className="rounded-none border-0"
          rows={list}
          rowKey={(r) => r.c.id}
          empty={<p className="px-5 py-6 text-sm text-muted">No commission records yet. Choose a period and calculate.</p>}
          columns={[
            { key: "p", header: "Period", cell: (r) => r.c.period },
            { key: "j", header: "Job", cell: (r) => (r.c.jobId ? <Link href={`/admin/jobs/${r.c.jobId}`} className="hover:underline">{r.job}</Link> : "—") },
            { key: "k", header: "Type", cell: (r) => titleCase(r.c.kind) },
            { key: "b", header: "Basis", className: "tabular text-right", headerClassName: "text-right", cell: (r) => (r.c.kind === "flat" ? "Flat" : `${formatCents(r.c.basisCents)} × ${(r.c.rateBps / 100).toFixed(2)}%`) },
            { key: "a", header: "Amount", className: "tabular text-right", headerClassName: "text-right", cell: (r) => formatCents(r.c.amountCents) },
            { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.c.status === "approved" ? "approved" : r.c.status === "exported" ? "completed" : "pending"} label={titleCase(r.c.status)} /> },
            { key: "d", header: "Job completed", cell: (r) => <span className="text-xs text-muted">{r.completedAt ? formatInTz(r.completedAt, tz, "date") : "—"}</span> },
          ]}
        />
      </Card>
      <Card>
        <CardHeader title="Approve pending" />
        <CardBody>
          {pendingIds.length && canApprove ? (
            <ApproveCommissionsForm userId={userId} records={pending.map((r) => ({ id: r.c.id, label: `${r.job ?? "—"} · ${titleCase(r.c.kind)}`, amount: formatCents(r.c.amountCents) }))} />
          ) : (
            <p className="text-sm text-muted">{pendingIds.length ? "You can view but not approve commissions." : "Nothing pending."}</p>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
