import type { Metadata } from "next";
import { and, asc, desc, eq, gte, lt, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { auditLogs, users } from "@/lib/db/schema";
import { getSetting } from "@/lib/settings";
import { Card, EmptyState, FilterBar, FilterSelect, Pagination, pageParam, strParam } from "@/components/ui/primitives";
import { addDaysToKey, formatInTz, zonedToUtc } from "@/lib/dates";
import { titleCase } from "@/lib/utils";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Audit log" };
const PAGE_SIZE = 40;

function fmt(v: unknown) {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string") return v.length > 300 ? `${v.slice(0, 300)}…` : v;
  const s = JSON.stringify(v);
  return s.length > 300 ? `${s.slice(0, 300)}…` : s;
}

/** Field-level comparison of two JSON snapshots (top-level keys). */
function Diff({ before, after }: { before: unknown; after: unknown }) {
  const isObj = (x: unknown): x is Record<string, unknown> => Boolean(x) && typeof x === "object" && !Array.isArray(x);
  if (!isObj(before) && !isObj(after)) {
    return (
      <div className="grid gap-2 sm:grid-cols-2">
        <pre className="overflow-x-auto rounded-md bg-danger-bg/50 p-2 text-[11px]">{fmt(before)}</pre>
        <pre className="overflow-x-auto rounded-md bg-success-bg/50 p-2 text-[11px]">{fmt(after)}</pre>
      </div>
    );
  }
  const b = isObj(before) ? before : {};
  const a = isObj(after) ? after : {};
  const keys = Array.from(new Set([...Object.keys(b), ...Object.keys(a)]));
  const rows = keys.map((k) => ({ k, b: b[k], a: a[k], changed: JSON.stringify(b[k]) !== JSON.stringify(a[k]) }));
  const changed = rows.filter((r) => r.changed);
  const shown = changed.length ? changed : rows;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-xs">
        <thead className="text-muted">
          <tr>
            <th className="py-1 pr-3 font-medium">Field</th>
            <th className="py-1 pr-3 font-medium">Before</th>
            <th className="py-1 font-medium">After</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {shown.map((r) => (
            <tr key={r.k} className="align-top">
              <td className="py-1 pr-3 font-mono">{r.k}</td>
              <td className={`py-1 pr-3 font-mono break-all ${r.changed ? "text-danger" : "text-muted"}`}>{fmt(r.b)}</td>
              <td className={`py-1 font-mono break-all ${r.changed ? "text-success" : "text-muted"}`}>{fmt(r.a)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {changed.length ? <p className="mt-1 text-[11px] text-faint">{rows.length - changed.length} unchanged field(s) hidden.</p> : null}
    </div>
  );
}

export default async function AuditLogPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { ctx, section } = await requireSection("audit");
  const params = await searchParams;
  const db = await getDb();
  const tz = (await getSetting(db, ctx.orgId, "regional")).timezone;
  const page = pageParam(params.page);
  const q = strParam(params.q);
  const entity = strParam(params.entity);
  const user = strParam(params.user);
  const from = strParam(params.from);
  const to = strParam(params.to);

  const where: SQL[] = [eq(auditLogs.orgId, ctx.orgId)];
  if (q) where.push(sql`(${auditLogs.action} ilike ${`%${q}%`} or ${auditLogs.summary} ilike ${`%${q}%`})`);
  if (entity) where.push(eq(auditLogs.entityType, entity));
  if (user && /^[0-9a-f-]{36}$/.test(user)) where.push(eq(auditLogs.userId, user));
  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) where.push(gte(auditLogs.createdAt, zonedToUtc(from, "00:00", tz)));
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) where.push(lt(auditLogs.createdAt, zonedToUtc(addDaysToKey(to, 1), "00:00", tz)));
  const cond = and(...where);
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(auditLogs).where(cond);
  const rows = await db
    .select({ a: auditLogs, name: users.name })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.userId))
    .where(cond)
    .orderBy(desc(auditLogs.createdAt))
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE);
  const entities = await db.selectDistinct({ e: auditLogs.entityType }).from(auditLogs).where(eq(auditLogs.orgId, ctx.orgId)).orderBy(asc(auditLogs.entityType));
  const staff = await db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.orgId, ctx.orgId), eq(users.kind, "staff"))).orderBy(asc(users.name));
  return (
    <SectionHeader section={section} canEdit>
      <FilterBar path="/admin/settings/audit" params={params} searchPlaceholder="Action or summary…">
        <FilterSelect name="entity" label="Entity" value={entity} options={entities.map((e) => ({ value: e.e, label: titleCase(e.e) }))} />
        <FilterSelect name="user" label="User" value={user} options={staff.map((s) => ({ value: s.id, label: s.name }))} />
        <label className="text-xs text-muted">
          <span className="sr-only">From</span>
          <input type="date" name="from" defaultValue={from ?? ""} aria-label="From date" className="h-9 rounded-lg border border-border-strong bg-surface px-2 text-sm text-fg" />
        </label>
        <label className="text-xs text-muted">
          <span className="sr-only">To</span>
          <input type="date" name="to" defaultValue={to ?? ""} aria-label="To date" className="h-9 rounded-lg border border-border-strong bg-surface px-2 text-sm text-fg" />
        </label>
      </FilterBar>
      {rows.length === 0 ? (
        <EmptyState title="No audit entries match" description="Try a wider date range or clear the filters." />
      ) : (
        <Card>
          <ul className="divide-y divide-border">
            {rows.map(({ a, name }) => (
              <li key={a.id}>
                <details className="group px-4 py-3 sm:px-5">
                  <summary className="flex cursor-pointer list-none flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-fg">{a.summary}</span>
                      <span className="block text-xs text-muted">
                        <span className="font-mono">{a.action}</span> · {titleCase(a.entityType)}
                        {a.entityId ? <span className="font-mono"> · {a.entityId.slice(0, 8)}</span> : null}
                        {a.reason ? ` · “${a.reason}”` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-muted">
                      {name ?? "System"} · {formatInTz(a.createdAt, tz)}
                    </span>
                  </summary>
                  <div className="mt-3">
                    {a.before === null && a.after === null ? <p className="text-xs text-muted">No before/after snapshot recorded for this event.</p> : <Diff before={a.before} after={a.after} />}
                    {a.ip ? <p className="mt-2 text-[11px] text-faint">IP {a.ip}</p> : null}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Pagination path="/admin/settings/audit" page={page} pageSize={PAGE_SIZE} total={total} params={params} />
    </SectionHeader>
  );
}
