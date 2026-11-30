import { sql, type SQL } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import type { WeeklyHours } from "@/lib/db/schema";
import { addDaysToKey, startOfZonedDay, weekdayOfKey, zonedDateKey, zonedParts, parseTimeToMinutes } from "@/lib/dates";
import { coverageLabel } from "@/lib/catalog/coverage";
import { stockSummary } from "./inventory";

/**
 * Owner dashboard + reporting calculations. Every number shown on the
 * dashboard, in reports and by the AI assistant comes from these functions so
 * the definitions (documented in METRIC_DEFINITIONS) stay consistent.
 * Periods are half-open [from, to) instants computed in the business time zone.
 */

export type ServiceCategory = "automotive" | "residential" | "commercial";
export const SERVICE_CATEGORIES: { value: ServiceCategory; label: string }[] = [
  { value: "automotive", label: "Automotive" },
  { value: "residential", label: "Residential" },
  { value: "commercial", label: "Commercial" },
];

export type DashFilters = { orgId: string; locationIds: string[] | null; category: ServiceCategory | null; employeeId: string | null; tz: string };
export type Period = { from: Date; to: Date };
export type ResolvedPeriod = Period & { preset: string; fromKey: string; toKey: string; label: string; days: number; prev: Period };

export const PERIOD_PRESETS = [
  { value: "today", label: "Today" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "mtd", label: "Month to date" },
  { value: "qtd", label: "Quarter to date" },
  { value: "ytd", label: "Year to date" },
  { value: "custom", label: "Custom range" },
];

export const COMPLETED_JOB_STATUSES = ["completed", "ready_for_pickup", "delivered", "closed"] as const;
export const IN_PROGRESS_JOB_STATUSES = ["checked_in", "inspection_complete", "ready_for_production", "tint_removal", "preparation", "installation", "quality_inspection", "correction_required"] as const;
export const OPEN_INVOICE_STATUSES = ["unpaid", "sent", "partially_paid", "overdue"] as const;
/** Payment rows that represent money that was actually received at some point (refunds are subtracted separately). */
export const RECEIVED_PAYMENT_STATUSES = ["succeeded", "partially_refunded", "refunded", "disputed"] as const;

/* ───────────────────────────── Definitions ───────────────────────────── */

export const METRIC_DEFINITIONS: Record<string, string> = {
  revenue:
    "Cash basis. Sum of payments received in the period (status succeeded, partially refunded, refunded or disputed — i.e. money that was actually collected, including deposits) minus succeeded refunds issued in the period (lost chargebacks are recorded as refunds). Credit notes and deposit applications are not cash and are excluded. Location = the payment's invoice location.",
  newLeads: "Count of leads created in the period (any source, any stage).",
  openEstimates: "Snapshot now: estimates with status Sent or Viewed. Value = sum of their headline totals (incl. tax).",
  acceptedEstimates: "Estimates whose acceptance date falls in the period (status Accepted or Converted to a job).",
  conversion: "Cohort rate: of the estimates first sent in the period, the share that are now Accepted or Converted. Denominator = estimates sent in the period.",
  scheduledJobs: "Snapshot now: jobs in status Scheduled.",
  inProgressJobs: "Snapshot now: jobs between check-in and quality inspection (checked in, inspection complete, ready, removal, prep, installation, QC, correction).",
  completedJobs: "Jobs whose completion timestamp falls in the period (status completed, ready for pickup, delivered or closed).",
  outstanding: "Snapshot now: sum of balances (total − paid − credited) on invoices in status Unpaid, Sent, Partially paid or Overdue.",
  avgTicket: "Mean total (incl. tax) of Paid invoices of kind Final, Standard or Consolidated issued in the period. Deposit invoices are excluded so a job is not counted twice.",
  estimatedGp:
    "For estimates accepted in the period: accepted option total before tax (subtotal − discounts) − the job's estimated material cost − estimated labor (job estimated labor minutes × average installer hourly cost). Jobs with no material estimate recorded count material as $0 and are flagged.",
  actualGp: "For jobs completed in the period: price before tax (final invoice subtotal − discounts, falling back to the accepted option) − actual material consumed (inventory ledger cost incl. waste) − labor cost (logged minutes × each installer's hourly cost).",
  grossMargin: "Actual gross profit ÷ pre-tax revenue of the same completed jobs.",
  cac: "Marketing-category expenses incurred in the period ÷ customers created in the period. Org-wide (unallocated) expenses are included only when viewing all locations. Shows “Not enough data” when there are no marketing expenses or no new customers.",
  repeatRate: "All time: customers with 2 or more completed jobs ÷ customers with at least 1 completed job.",
  employeeUtilization:
    "Installer time-entry minutes logged in the period ÷ their scheduled working minutes (weekly working hours, minus approved time off) for the elapsed part of the period.",
  bayUtilization: "Booked appointment minutes on bays (excluding cancelled, expired, no-show and unconfirmed holds) clipped to the period ÷ open bay minutes (location opening hours × active bays, minus closures).",
};

/* ───────────────────────────── Periods ───────────────────────────── */

export function resolvePeriod(preset: string | undefined, fromStr: string | undefined, toStr: string | undefined, tz: string): ResolvedPeriod {
  const today = zonedDateKey(new Date(), tz);
  const p = zonedParts(new Date(), tz);
  let fromKey = addDaysToKey(today, -29);
  let toKey = today;
  let key = preset ?? "30d";
  const valid = (s?: string) => Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s));
  switch (key) {
    case "today":
      fromKey = today;
      break;
    case "7d":
      fromKey = addDaysToKey(today, -6);
      break;
    case "mtd":
      fromKey = `${p.year}-${String(p.month).padStart(2, "0")}-01`;
      break;
    case "qtd":
      fromKey = `${p.year}-${String(Math.floor((p.month - 1) / 3) * 3 + 1).padStart(2, "0")}-01`;
      break;
    case "ytd":
      fromKey = `${p.year}-01-01`;
      break;
    case "custom":
      if (valid(fromStr) && valid(toStr)) {
        fromKey = fromStr! <= toStr! ? fromStr! : toStr!;
        toKey = fromStr! <= toStr! ? toStr! : fromStr!;
      } else key = "30d";
      break;
    default:
      key = "30d";
  }
  const from = startOfZonedDay(fromKey, tz);
  const to = startOfZonedDay(addDaysToKey(toKey, 1), tz);
  const days = Math.max(1, Math.round((to.getTime() - from.getTime()) / 86400_000));
  const span = to.getTime() - from.getTime();
  const label = PERIOD_PRESETS.find((x) => x.value === key)?.label ?? "Custom";
  return { preset: key, from, to, fromKey, toKey, days, label: key === "custom" ? `${fromKey} → ${toKey}` : label, prev: { from: new Date(from.getTime() - span), to: from } };
}

/** Today / week-to-date (Mon) / month-to-date / year-to-date in the business zone. */
export function standardPeriods(tz: string) {
  const today = zonedDateKey(new Date(), tz);
  const p = zonedParts(new Date(), tz);
  const end = startOfZonedDay(addDaysToKey(today, 1), tz);
  const wd = weekdayOfKey(today);
  const monday = addDaysToKey(today, -((wd + 6) % 7));
  return {
    today: { from: startOfZonedDay(today, tz), to: end },
    week: { from: startOfZonedDay(monday, tz), to: end },
    month: { from: startOfZonedDay(`${p.year}-${String(p.month).padStart(2, "0")}-01`, tz), to: end },
    ytd: { from: startOfZonedDay(`${p.year}-01-01`, tz), to: end },
  };
}

/* ───────────────────────────── SQL helpers ───────────────────────────── */

const R = (s: string) => sql.raw(s);
export const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;

/** Driver-agnostic row extraction for db.execute (PGlite returns {rows}, postgres-js returns an array). */
export async function rows<T>(db: DbOrTx, query: SQL): Promise<T[]> {
  const res = (await db.execute(query)) as unknown as { rows?: T[] } | T[];
  return Array.isArray(res) ? res : (res.rows ?? []);
}

export const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

export function inList(col: string, ids: string[] | null): SQL {
  if (ids === null) return sql`true`;
  if (!ids.length) return sql`false`;
  return sql`${R(col)} in (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})`;
}

export function between(col: string, p: Period): SQL {
  return sql`${R(col)} >= ${ts(p.from)} and ${R(col)} < ${ts(p.to)}`;
}

/** Category + employee conditions on a jobs alias. */
export function jobCond(a: string, f: DashFilters): SQL {
  const parts: SQL[] = [];
  if (f.category === "automotive") parts.push(sql`(${R(a)}.kind = 'automotive' or (${R(a)}.kind = 'warranty' and ${R(a)}.property_id is null))`);
  else if (f.category) parts.push(sql`${R(a)}.property_id in (select id from properties where kind = ${f.category})`);
  if (f.employeeId)
    parts.push(
      sql`(exists (select 1 from job_assignments ja where ja.job_id = ${R(a)}.id and ja.user_id = ${f.employeeId}::uuid) or exists (select 1 from estimates ee where ee.id = ${R(a)}.estimate_id and ee.created_by = ${f.employeeId}::uuid))`,
    );
  return parts.length ? sql.join(parts, sql` and `) : sql`true`;
}

const hasJobFilter = (f: DashFilters) => Boolean(f.category || f.employeeId);

export function paymentCond(a: string, f: DashFilters): SQL {
  const loc = inList(`${a}.location_id`, f.locationIds);
  if (!hasJobFilter(f)) return loc;
  return sql`${loc} and exists (select 1 from payment_allocations fpa join invoices fpi on fpi.id = fpa.invoice_id join jobs fpj on fpj.id = fpi.job_id where fpa.payment_id = ${R(a)}.id and ${jobCond("fpj", f)})`;
}

export function invoiceCond(a: string, f: DashFilters): SQL {
  const loc = inList(`${a}.location_id`, f.locationIds);
  if (!hasJobFilter(f)) return loc;
  return sql`${loc} and exists (select 1 from jobs fij where fij.id = ${R(a)}.job_id and ${jobCond("fij", f)})`;
}

export function estimateCond(a: string, f: DashFilters): SQL {
  const parts: SQL[] = [inList(`${a}.location_id`, f.locationIds)];
  if (f.category === "automotive") parts.push(sql`(${R(a)}.kind = 'automotive' or (${R(a)}.kind = 'manual' and ${R(a)}.property_id is null))`);
  else if (f.category) parts.push(sql`${R(a)}.property_id in (select id from properties where kind = ${f.category})`);
  if (f.employeeId) parts.push(sql`(${R(a)}.created_by = ${f.employeeId}::uuid or ${R(a)}.lead_id in (select id from leads where assigned_to = ${f.employeeId}::uuid))`);
  return sql.join(parts, sql` and `);
}

export function leadCond(a: string, f: DashFilters): SQL {
  const parts: SQL[] = [inList(`${a}.location_id`, f.locationIds)];
  if (f.category) parts.push(sql`${R(a)}.service_category = ${f.category}`);
  if (f.employeeId) parts.push(sql`${R(a)}.assigned_to = ${f.employeeId}::uuid`);
  return sql.join(parts, sql` and `);
}

export function apptCond(a: string, f: DashFilters): SQL {
  const parts: SQL[] = [inList(`${a}.location_id`, f.locationIds)];
  if (f.category === "automotive") parts.push(sql`${R(a)}.vehicle_id is not null`);
  else if (f.category) parts.push(sql`${R(a)}.property_id in (select id from properties where kind = ${f.category})`);
  if (f.employeeId) parts.push(sql`${R(a)}.technician_id = ${f.employeeId}::uuid`);
  return sql.join(parts, sql` and `);
}

export function customerCond(a: string, f: DashFilters): SQL {
  const parts: SQL[] = [inList(`${a}.location_id`, f.locationIds), sql`${R(a)}.deleted_at is null`, sql`${R(a)}.merged_into_id is null`];
  if (f.category === "automotive") parts.push(sql`${R(a)}.type in ('individual','dealership','fleet')`);
  else if (f.category === "residential") parts.push(sql`${R(a)}.type = 'residential'`);
  else if (f.category === "commercial") parts.push(sql`${R(a)}.type in ('commercial','property_manager','contractor')`);
  if (f.employeeId) parts.push(sql`${R(a)}.assigned_to = ${f.employeeId}::uuid`);
  return sql.join(parts, sql` and `);
}

export const statusIn = (col: string, list: readonly string[]) => sql`${R(col)} in (${sql.join(list.map((s) => sql`${s}`), sql`, `)})`;

/** Pre-tax job price: final invoice (subtotal − discount, incl. change orders) → accepted option → price total backed out of tax. */
export const jobPreTax = (j: string) =>
  sql`coalesce(
    (select fi.subtotal_cents - fi.discount_cents from invoices fi where fi.job_id = ${R(j)}.id and fi.kind = 'final' and fi.status <> 'void' order by fi.created_at limit 1),
    (select o.subtotal_cents - o.discount_cents from estimates e2 join estimate_options o on o.id = e2.selected_option_id where e2.id = ${R(j)}.estimate_id),
    round(${R(j)}.price_total_cents * 10000.0 / (10000 + coalesce((select tax_rate_bps from locations lx where lx.id = ${R(j)}.location_id), 0)))
  )`;

export function trendDelta(current: number, previous: number): { value: string; up: boolean } | null {
  if (!previous && !current) return null;
  if (!previous) return { value: "new", up: current >= 0 };
  const pct = ((current - previous) / Math.abs(previous)) * 100;
  return { value: `${pct >= 0 ? "▲" : "▼"} ${Math.abs(pct).toFixed(Math.abs(pct) < 10 ? 1 : 0)}%`, up: pct >= 0 };
}

export function ratio(n: number, d: number): number | null {
  return d > 0 ? n / d : null;
}

/* ───────────────────────────── Core metrics ───────────────────────────── */

export async function revenue(db: DbOrTx, f: DashFilters, p: Period) {
  const [g] = await rows<{ gross: number; n: number; fees: number }>(
    db,
    sql`select coalesce(sum(py.amount_cents), 0)::float8 as gross, count(*)::int as n, coalesce(sum(py.fee_cents), 0)::float8 as fees
        from payments py where py.org_id = ${f.orgId}::uuid and ${statusIn("py.status", RECEIVED_PAYMENT_STATUSES)} and ${between("py.received_at", p)} and ${paymentCond("py", f)}`,
  );
  const [r] = await rows<{ refunds: number }>(
    db,
    sql`select coalesce(sum(rf.amount_cents), 0)::float8 as refunds from refunds rf join payments py on py.id = rf.payment_id
        where rf.org_id = ${f.orgId}::uuid and rf.status = 'succeeded' and ${between("rf.created_at", p)} and ${paymentCond("py", f)}`,
  );
  const grossCents = Math.round(num(g?.gross));
  const refundsCents = Math.round(num(r?.refunds));
  return { grossCents, refundsCents, netCents: grossCents - refundsCents, count: num(g?.n), feesCents: Math.round(num(g?.fees)) };
}

export type SeriesPoint = { key: string; label: string; netCents: number; prevCents: number };

export async function revenueSeries(db: DbOrTx, f: DashFilters, p: ResolvedPeriod): Promise<{ bucket: "day" | "week"; points: SeriesPoint[] }> {
  const bucket = p.days <= 31 ? "day" : "week";
  const trunc = bucket === "day" ? "day" : "week";
  const load = async (per: Period) => {
    const pay = await rows<{ k: string; v: number }>(
      db,
      sql`select to_char(date_trunc(${trunc}, py.received_at at time zone ${f.tz}), 'YYYY-MM-DD') as k, sum(py.amount_cents)::float8 as v
          from payments py where py.org_id = ${f.orgId}::uuid and ${statusIn("py.status", RECEIVED_PAYMENT_STATUSES)} and ${between("py.received_at", per)} and ${paymentCond("py", f)} group by 1`,
    );
    const ref = await rows<{ k: string; v: number }>(
      db,
      sql`select to_char(date_trunc(${trunc}, rf.created_at at time zone ${f.tz}), 'YYYY-MM-DD') as k, sum(rf.amount_cents)::float8 as v
          from refunds rf join payments py on py.id = rf.payment_id where rf.org_id = ${f.orgId}::uuid and rf.status = 'succeeded' and ${between("rf.created_at", per)} and ${paymentCond("py", f)} group by 1`,
    );
    const m = new Map<string, number>();
    for (const r of pay) m.set(r.k, (m.get(r.k) ?? 0) + num(r.v));
    for (const r of ref) m.set(r.k, (m.get(r.k) ?? 0) - num(r.v));
    return m;
  };
  const cur = await load(p);
  const prev = await load(p.prev);
  const keys: string[] = [];
  const prevKeys: string[] = [];
  const step = bucket === "day" ? 1 : 7;
  const align = (k: string) => (bucket === "day" ? k : addDaysToKey(k, -((weekdayOfKey(k) + 6) % 7)));
  for (let k = align(p.fromKey); k <= p.toKey; k = addDaysToKey(k, step)) keys.push(k);
  const prevFromKey = zonedDateKey(p.prev.from, f.tz);
  for (let i = 0, k = align(prevFromKey); i < keys.length; i++, k = addDaysToKey(k, step)) prevKeys.push(k);
  const fmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return {
    bucket,
    points: keys.map((k, i) => ({ key: k, label: (bucket === "week" ? "Wk " : "") + fmt.format(new Date(`${k}T12:00:00Z`)), netCents: Math.round(cur.get(k) ?? 0), prevCents: Math.round(prev.get(prevKeys[i]) ?? 0) })),
  };
}

export async function newLeads(db: DbOrTx, f: DashFilters, p: Period) {
  const [r] = await rows<{ n: number }>(db, sql`select count(*)::int as n from leads l where l.org_id = ${f.orgId}::uuid and ${between("l.created_at", p)} and ${leadCond("l", f)}`);
  return num(r?.n);
}

export async function openEstimates(db: DbOrTx, f: DashFilters) {
  const [r] = await rows<{ n: number; v: number }>(
    db,
    sql`select count(*)::int as n, coalesce(sum(e.total_cents), 0)::float8 as v from estimates e where e.org_id = ${f.orgId}::uuid and e.status in ('sent','viewed') and ${estimateCond("e", f)}`,
  );
  return { count: num(r?.n), valueCents: Math.round(num(r?.v)) };
}

export async function estimateConversion(db: DbOrTx, f: DashFilters, p: Period) {
  const [r] = await rows<{ sent: number; won: number; sent_value: number; won_value: number }>(
    db,
    sql`select count(*)::int as sent, count(*) filter (where e.status in ('accepted','converted'))::int as won,
               coalesce(sum(e.total_cents), 0)::float8 as sent_value, coalesce(sum(e.total_cents) filter (where e.status in ('accepted','converted')), 0)::float8 as won_value
        from estimates e where e.org_id = ${f.orgId}::uuid and ${between("e.sent_at", p)} and ${estimateCond("e", f)}`,
  );
  const [a] = await rows<{ n: number; v: number }>(
    db,
    sql`select count(*)::int as n, coalesce(sum(e.total_cents), 0)::float8 as v from estimates e where e.org_id = ${f.orgId}::uuid and e.status in ('accepted','converted') and ${between("e.accepted_at", p)} and ${estimateCond("e", f)}`,
  );
  const sent = num(r?.sent);
  const won = num(r?.won);
  return { sent, wonOfSent: won, sentValueCents: Math.round(num(r?.sent_value)), wonValueCents: Math.round(num(r?.won_value)), rate: ratio(won, sent), acceptedInPeriod: num(a?.n), acceptedValueCents: Math.round(num(a?.v)) };
}

export async function jobCounts(db: DbOrTx, f: DashFilters, p: Period) {
  const [r] = await rows<{ scheduled: number; in_progress: number; completed: number }>(
    db,
    sql`select count(*) filter (where j.status = 'scheduled')::int as scheduled,
               count(*) filter (where ${statusIn("j.status", IN_PROGRESS_JOB_STATUSES)})::int as in_progress,
               count(*) filter (where ${statusIn("j.status", COMPLETED_JOB_STATUSES)} and ${between("j.completed_at", p)})::int as completed
        from jobs j where j.org_id = ${f.orgId}::uuid and ${inList("j.location_id", f.locationIds)} and ${jobCond("j", f)}`,
  );
  return { scheduled: num(r?.scheduled), inProgress: num(r?.in_progress), completed: num(r?.completed) };
}

export async function outstandingInvoices(db: DbOrTx, f: DashFilters) {
  const [r] = await rows<{ n: number; bal: number; od_n: number; od_bal: number }>(
    db,
    sql`select count(*)::int as n, coalesce(sum(i.total_cents - i.paid_cents - i.credited_cents), 0)::float8 as bal,
               count(*) filter (where i.due_at < now())::int as od_n, coalesce(sum(i.total_cents - i.paid_cents - i.credited_cents) filter (where i.due_at < now()), 0)::float8 as od_bal
        from invoices i where i.org_id = ${f.orgId}::uuid and ${statusIn("i.status", OPEN_INVOICE_STATUSES)} and i.total_cents - i.paid_cents - i.credited_cents > 0 and ${invoiceCond("i", f)}`,
  );
  return { count: num(r?.n), balanceCents: Math.round(num(r?.bal)), overdueCount: num(r?.od_n), overdueCents: Math.round(num(r?.od_bal)) };
}

export async function averageTicket(db: DbOrTx, f: DashFilters, p: Period) {
  const [r] = await rows<{ n: number; total: number }>(
    db,
    sql`select count(*)::int as n, coalesce(sum(i.total_cents), 0)::float8 as total from invoices i
        where i.org_id = ${f.orgId}::uuid and i.status = 'paid' and i.kind in ('final','standard','consolidated') and ${between("i.issued_at", p)} and ${invoiceCond("i", f)}`,
  );
  const n = num(r?.n);
  return { count: n, totalCents: Math.round(num(r?.total)), avgCents: n ? Math.round(num(r?.total) / n) : null };
}

export async function averageInstallerHourlyCost(db: DbOrTx, orgId: string) {
  const [r] = await rows<{ c: number }>(
    db,
    sql`select coalesce(avg(ep.hourly_cost_cents), 0)::float8 as c from employee_profiles ep join users u on u.id = ep.user_id
        where ep.org_id = ${orgId}::uuid and ep.is_installer and ep.hourly_cost_cents > 0 and u.is_active`,
  );
  return Math.round(num(r?.c));
}

export async function estimatedGrossProfit(db: DbOrTx, f: DashFilters, p: Period) {
  const hourly = await averageInstallerHourlyCost(db, f.orgId);
  const [r] = await rows<{ n: number; rev: number; mat: number; lab_min: number; missing: number }>(
    db,
    sql`select count(*)::int as n, coalesce(sum(o.subtotal_cents - o.discount_cents), 0)::float8 as rev,
               coalesce(sum(j.estimated_material_cents), 0)::float8 as mat, coalesce(sum(j.estimated_labor_min), 0)::float8 as lab_min,
               count(*) filter (where coalesce(j.estimated_material_cents, 0) = 0)::int as missing
        from estimates e join estimate_options o on o.id = e.selected_option_id join jobs j on j.estimate_id = e.id
        where e.org_id = ${f.orgId}::uuid and e.status in ('accepted','converted') and ${between("e.accepted_at", p)} and ${estimateCond("e", f)}`,
  );
  const revenueCents = Math.round(num(r?.rev));
  const materialCents = Math.round(num(r?.mat));
  const laborCents = Math.round((num(r?.lab_min) / 60) * hourly);
  const gpCents = revenueCents - materialCents - laborCents;
  return { jobs: num(r?.n), revenueCents, materialCents, laborCents, gpCents, marginBps: revenueCents ? Math.round((gpCents / revenueCents) * 10000) : null, missingMaterial: num(r?.missing), avgHourlyCostCents: hourly };
}

export type JobProfitRow = { id: string; number: string; title: string; locationId: string; completedAt: Date; revenueCents: number; materialCents: number; laborCents: number; laborMin: number; estLaborMin: number; estMaterialCents: number; gpCents: number };

export async function completedJobProfit(db: DbOrTx, f: DashFilters, p: Period): Promise<JobProfitRow[]> {
  const list = await rows<{ id: string; number: string; title: string; location_id: string; completed_at: string | Date; rev: number; mat: number; lab: number; lab_min: number; est_min: number; est_mat: number }>(
    db,
    sql`select j.id, j.number, j.title, j.location_id, j.completed_at, ${jobPreTax("j")}::float8 as rev, j.actual_material_cents::float8 as mat, j.labor_cost_cents::float8 as lab,
               j.actual_labor_min::float8 as lab_min, j.estimated_labor_min::float8 as est_min, j.estimated_material_cents::float8 as est_mat
        from jobs j where j.org_id = ${f.orgId}::uuid and j.kind <> 'warranty' and ${statusIn("j.status", COMPLETED_JOB_STATUSES)} and ${between("j.completed_at", p)}
          and ${inList("j.location_id", f.locationIds)} and ${jobCond("j", f)} order by j.completed_at desc`,
  );
  return list.map((r) => {
    const revenueCents = Math.round(num(r.rev));
    const materialCents = Math.round(num(r.mat));
    const laborCents = Math.round(num(r.lab));
    return { id: r.id, number: r.number, title: r.title, locationId: r.location_id, completedAt: new Date(r.completed_at), revenueCents, materialCents, laborCents, laborMin: num(r.lab_min), estLaborMin: num(r.est_min), estMaterialCents: Math.round(num(r.est_mat)), gpCents: revenueCents - materialCents - laborCents };
  });
}

export async function actualGrossProfit(db: DbOrTx, f: DashFilters, p: Period) {
  const list = await completedJobProfit(db, f, p);
  const revenueCents = list.reduce((s, j) => s + j.revenueCents, 0);
  const materialCents = list.reduce((s, j) => s + j.materialCents, 0);
  const laborCents = list.reduce((s, j) => s + j.laborCents, 0);
  const gpCents = revenueCents - materialCents - laborCents;
  return { jobs: list.length, revenueCents, materialCents, laborCents, gpCents, marginBps: revenueCents ? Math.round((gpCents / revenueCents) * 10000) : null };
}

export async function acquisitionCost(db: DbOrTx, f: DashFilters, p: Period) {
  const expLoc = f.locationIds === null ? sql`true` : inList("x.location_id", f.locationIds);
  const [m] = await rows<{ v: number }>(
    db,
    sql`select coalesce(sum(x.amount_cents), 0)::float8 as v from expenses x join expense_categories c on c.id = x.category_id
        where x.org_id = ${f.orgId}::uuid and c.name ilike '%marketing%' and x.incurred_on >= ${zonedDateKey(p.from, f.tz)}::date and x.incurred_on < ${zonedDateKey(p.to, f.tz)}::date and ${expLoc}`,
  );
  const [c] = await rows<{ n: number }>(db, sql`select count(*)::int as n from customers c where c.org_id = ${f.orgId}::uuid and ${between("c.created_at", p)} and ${customerCond("c", f)}`);
  const marketingCents = Math.round(num(m?.v));
  const newCustomers = num(c?.n);
  return { marketingCents, newCustomers, cacCents: marketingCents > 0 && newCustomers > 0 ? Math.round(marketingCents / newCustomers) : null };
}

export async function repeatCustomerRate(db: DbOrTx, f: DashFilters) {
  const [r] = await rows<{ total: number; repeat: number }>(
    db,
    sql`select count(*)::int as total, count(*) filter (where n >= 2)::int as repeat from (
          select j.customer_id, count(*) as n from jobs j where j.org_id = ${f.orgId}::uuid and ${statusIn("j.status", COMPLETED_JOB_STATUSES)}
            and ${inList("j.location_id", f.locationIds)} and ${jobCond("j", f)} group by j.customer_id) t`,
  );
  return { total: num(r?.total), repeat: num(r?.repeat), rate: ratio(num(r?.repeat), num(r?.total)) };
}

function minutesInHours(hours: WeeklyHours, dateKey: string) {
  const h = hours[String(weekdayOfKey(dateKey))];
  if (!h) return null;
  return { open: parseTimeToMinutes(h.open), close: parseTimeToMinutes(h.close) };
}

export async function employeeUtilization(db: DbOrTx, f: DashFilters, p: Period) {
  const end = new Date(Math.min(p.to.getTime(), Date.now()));
  const per: Period = { from: p.from, to: end };
  if (end <= p.from) return { loggedMin: 0, scheduledMin: 0, rate: null, installers: [] as { userId: string; name: string; loggedMin: number; scheduledMin: number }[] };
  const people = await rows<{ id: string; name: string; hours: WeeklyHours; loc_hours: WeeklyHours | null }>(
    db,
    sql`select u.id, u.name, ep.working_hours as hours,
               (select l.hours from location_memberships lm join locations l on l.id = lm.location_id where lm.user_id = u.id order by l.name limit 1) as loc_hours
        from users u join employee_profiles ep on ep.user_id = u.id
        where u.org_id = ${f.orgId}::uuid and u.kind = 'staff' and u.is_active and ep.is_installer
          ${f.locationIds === null ? sql`` : sql`and exists (select 1 from location_memberships lm2 where lm2.user_id = u.id and ${inList("lm2.location_id", f.locationIds)})`}
          ${f.employeeId ? sql`and u.id = ${f.employeeId}::uuid` : sql``}`,
  );
  if (!people.length) return { loggedMin: 0, scheduledMin: 0, rate: null, installers: [] };
  const ids = people.map((x) => x.id);
  const logged = await rows<{ user_id: string; m: number }>(
    db,
    sql`select te.user_id, coalesce(sum(te.minutes), 0)::float8 as m from time_entries te where te.org_id = ${f.orgId}::uuid and ${inList("te.user_id", ids)} and ${between("te.started_at", per)} group by te.user_id`,
  );
  const off = await rows<{ user_id: string; starts_at: string | Date; ends_at: string | Date }>(
    db,
    sql`select t.user_id, t.starts_at, t.ends_at from time_off_requests t where t.status = 'approved' and ${inList("t.user_id", ids)} and t.starts_at < ${ts(end)} and t.ends_at > ${ts(p.from)}`,
  );
  const fromKey = zonedDateKey(p.from, f.tz);
  const lastKey = zonedDateKey(new Date(end.getTime() - 1), f.tz);
  const out = people.map((person) => {
    const hours = person.hours && Object.keys(person.hours).length ? person.hours : (person.loc_hours ?? {});
    let scheduled = 0;
    for (let k = fromKey; k <= lastKey; k = addDaysToKey(k, 1)) {
      const w = minutesInHours(hours, k);
      if (!w) continue;
      const dayStart = startOfZonedDay(k, f.tz).getTime();
      const ws = dayStart + w.open * 60000;
      const we = Math.min(dayStart + w.close * 60000, end.getTime());
      if (we <= ws) continue;
      let mins = (we - ws) / 60000;
      for (const o of off.filter((x) => x.user_id === person.id)) {
        const os = Math.max(ws, new Date(o.starts_at).getTime());
        const oe = Math.min(we, new Date(o.ends_at).getTime());
        if (oe > os) mins -= (oe - os) / 60000;
      }
      scheduled += Math.max(0, mins);
    }
    return { userId: person.id, name: person.name, loggedMin: Math.round(num(logged.find((l) => l.user_id === person.id)?.m)), scheduledMin: Math.round(scheduled) };
  });
  const loggedMin = out.reduce((s, x) => s + x.loggedMin, 0);
  const scheduledMin = out.reduce((s, x) => s + x.scheduledMin, 0);
  return { loggedMin, scheduledMin, rate: ratio(loggedMin, scheduledMin), installers: out };
}

export async function bayUtilization(db: DbOrTx, f: DashFilters, p: Period) {
  const locs = await rows<{ id: string; name: string; hours: WeeklyHours; timezone: string; bays: number }>(
    db,
    sql`select l.id, l.name, l.hours, l.timezone, (select count(*)::int from installation_bays b where b.location_id = l.id and b.is_active) as bays
        from locations l where l.org_id = ${f.orgId}::uuid and l.is_active and ${inList("l.id", f.locationIds)}`,
  );
  const closures = await rows<{ location_id: string | null; date: string }>(db, sql`select c.location_id, to_char(c.date, 'YYYY-MM-DD') as date from closures c where c.org_id = ${f.orgId}::uuid`);
  const booked = await rows<{ location_id: string; m: number }>(
    db,
    sql`select a.location_id, coalesce(sum(extract(epoch from (least(a.ends_at, ${ts(p.to)}) - greatest(a.starts_at, ${ts(p.from)}))) / 60), 0)::float8 as m
        from appointments a where a.org_id = ${f.orgId}::uuid and a.bay_id is not null and a.status not in ('cancelled','expired','no_show','hold')
          and a.starts_at < ${ts(p.to)} and a.ends_at > ${ts(p.from)} and ${apptCond("a", f)} group by a.location_id`,
  );
  const perLocation = locs.map((l) => {
    let open = 0;
    const fromKey = zonedDateKey(p.from, l.timezone);
    const lastKey = zonedDateKey(new Date(p.to.getTime() - 1), l.timezone);
    for (let k = fromKey; k <= lastKey; k = addDaysToKey(k, 1)) {
      if (closures.some((c) => c.date === k && (!c.location_id || c.location_id === l.id))) continue;
      const w = minutesInHours(l.hours, k);
      if (w && w.close > w.open) open += (w.close - w.open) * num(l.bays);
    }
    const b = Math.round(num(booked.find((x) => x.location_id === l.id)?.m));
    return { locationId: l.id, name: l.name, bays: num(l.bays), openMin: open, bookedMin: b, rate: ratio(b, open) };
  });
  const bookedMin = perLocation.reduce((s, x) => s + x.bookedMin, 0);
  const openMin = perLocation.reduce((s, x) => s + x.openMin, 0);
  return { bookedMin, openMin, rate: ratio(bookedMin, openMin), perLocation };
}

/* ───────────────────────────── Widgets ───────────────────────────── */

export async function pipelineByStage(db: DbOrTx, f: DashFilters) {
  const list = await rows<{ key: string; name: string; kind: string; position: number; n: number; v: number }>(
    db,
    sql`select s.key, s.name, s.kind, s.position, count(l.id)::int as n, coalesce(sum(l.value_cents), 0)::float8 as v
        from pipeline_stages s left join leads l on l.org_id = s.org_id and l.stage_key = s.key and l.status = 'open' and ${leadCond("l", f)}
        where s.org_id = ${f.orgId}::uuid and s.kind = 'open' group by s.key, s.name, s.kind, s.position order by s.position`,
  );
  return list.map((r) => ({ key: r.key, name: r.name, count: num(r.n), valueCents: Math.round(num(r.v)) }));
}

export async function upcomingAppointments(db: DbOrTx, f: DashFilters, limit = 8) {
  const list = await rows<{ id: string; title: string; starts_at: string | Date; status: string; kind: string; location: string; tech: string | null; customer_id: string | null; first_name: string | null; last_name: string | null; company_name: string | null }>(
    db,
    sql`select a.id, a.title, a.starts_at, a.status, a.kind, l.name as location, u.name as tech, c.id as customer_id, c.first_name, c.last_name, c.company_name
        from appointments a join locations l on l.id = a.location_id left join users u on u.id = a.technician_id left join customers c on c.id = a.customer_id
        where a.org_id = ${f.orgId}::uuid and a.starts_at >= now() and a.status in ('pending_deposit','confirmed','checked_in','in_progress') and ${apptCond("a", f)}
        order by a.starts_at limit ${limit}`,
  );
  return list.map((a) => ({ id: a.id, title: a.title, startsAt: new Date(a.starts_at), status: a.status, kind: a.kind, location: a.location, technician: a.tech, customerId: a.customer_id, customer: { firstName: a.first_name, lastName: a.last_name, companyName: a.company_name } }));
}

export async function productionSummary(db: DbOrTx, f: DashFilters) {
  const list = await rows<{ status: string; n: number }>(
    db,
    sql`select j.status, count(*)::int as n from jobs j where j.org_id = ${f.orgId}::uuid and j.status not in ('closed','cancelled','delivered')
          and ${inList("j.location_id", f.locationIds)} and ${jobCond("j", f)} group by j.status`,
  );
  return list.map((r) => ({ status: r.status, count: num(r.n) }));
}

export async function recentPayments(db: DbOrTx, f: DashFilters, limit = 8) {
  const list = await rows<{ id: string; amount_cents: number; method: string; provider: string; status: string; received_at: string | Date; invoice_id: string | null; invoice_number: string | null; customer_id: string; first_name: string | null; last_name: string | null; company_name: string | null }>(
    db,
    sql`select py.id, py.amount_cents, py.method, py.provider, py.status, py.received_at,
               (select pa.invoice_id from payment_allocations pa where pa.payment_id = py.id limit 1) as invoice_id,
               (select i.number from payment_allocations pa join invoices i on i.id = pa.invoice_id where pa.payment_id = py.id limit 1) as invoice_number,
               c.id as customer_id, c.first_name, c.last_name, c.company_name
        from payments py join customers c on c.id = py.customer_id where py.org_id = ${f.orgId}::uuid and ${paymentCond("py", f)} order by py.received_at desc limit ${limit}`,
  );
  return list.map((r) => ({ id: r.id, amountCents: num(r.amount_cents), method: r.method, provider: r.provider, status: r.status, receivedAt: new Date(r.received_at), invoiceId: r.invoice_id, invoiceNumber: r.invoice_number, customerId: r.customer_id, customer: { firstName: r.first_name, lastName: r.last_name, companyName: r.company_name } }));
}

export async function outstandingEstimates(db: DbOrTx, f: DashFilters, limit = 8) {
  const list = await rows<{ id: string; number: string; title: string; status: string; total_cents: number; sent_at: string | Date | null; viewed_at: string | Date | null; customer_id: string; first_name: string | null; last_name: string | null; company_name: string | null }>(
    db,
    sql`select e.id, e.number, e.title, e.status, e.total_cents, e.sent_at, e.viewed_at, c.id as customer_id, c.first_name, c.last_name, c.company_name
        from estimates e join customers c on c.id = e.customer_id where e.org_id = ${f.orgId}::uuid and e.status in ('sent','viewed') and ${estimateCond("e", f)}
        order by e.sent_at asc nulls last limit ${limit}`,
  );
  return list.map((r) => ({ id: r.id, number: r.number, title: r.title, status: r.status, totalCents: num(r.total_cents), sentAt: r.sent_at ? new Date(r.sent_at) : null, viewedAt: r.viewed_at ? new Date(r.viewed_at) : null, customerId: r.customer_id, customer: { firstName: r.first_name, lastName: r.last_name, companyName: r.company_name } }));
}

export async function overdueInvoices(db: DbOrTx, f: DashFilters, limit = 8) {
  const list = await rows<{ id: string; number: string; status: string; due_at: string | Date; balance: number; customer_id: string; first_name: string | null; last_name: string | null; company_name: string | null }>(
    db,
    sql`select i.id, i.number, i.status, i.due_at, (i.total_cents - i.paid_cents - i.credited_cents)::int as balance, c.id as customer_id, c.first_name, c.last_name, c.company_name
        from invoices i join customers c on c.id = i.customer_id
        where i.org_id = ${f.orgId}::uuid and ${statusIn("i.status", OPEN_INVOICE_STATUSES)} and i.due_at < now() and i.total_cents - i.paid_cents - i.credited_cents > 0 and ${invoiceCond("i", f)}
        order by i.due_at asc limit ${limit}`,
  );
  return list.map((r) => ({ id: r.id, number: r.number, status: r.status, dueAt: new Date(r.due_at), balanceCents: num(r.balance), customerId: r.customer_id, customer: { firstName: r.first_name, lastName: r.last_name, companyName: r.company_name } }));
}

export async function inventoryAlerts(db: DbOrTx, f: DashFilters) {
  const stock = await stockSummary(db, f.orgId, f.locationIds);
  const items = await rows<{ id: string; name: string; sku: string; unit: string; reorder_point: number; reorder_qty: number; kind: string }>(
    db,
    sql`select id, name, sku, unit, reorder_point, reorder_qty, kind from inventory_items where org_id = ${f.orgId}::uuid and is_active and reorder_point > 0`,
  );
  const locs = await rows<{ id: string; name: string }>(db, sql`select id, name from locations where org_id = ${f.orgId}::uuid`);
  const out: { itemId: string; name: string; sku: string; unit: string; kind: string; locationId: string; location: string; onHand: number; reorderPoint: number; reorderQty: number }[] = [];
  for (const s of stock) {
    const it = items.find((i) => i.id === s.itemId);
    if (!it || s.qty > num(it.reorder_point)) continue;
    out.push({ itemId: it.id, name: it.name, sku: it.sku, unit: it.unit, kind: it.kind, locationId: s.locationId, location: locs.find((l) => l.id === s.locationId)?.name ?? "—", onHand: s.qty, reorderPoint: num(it.reorder_point), reorderQty: num(it.reorder_qty) });
  }
  return out.sort((a, b) => a.onHand / Math.max(a.reorderPoint, 1) - b.onHand / Math.max(b.reorderPoint, 1));
}

export async function recentActivity(db: DbOrTx, f: DashFilters, limit = 10) {
  const list = await rows<{ id: string; type: string; summary: string; created_at: string | Date; customer_id: string; first_name: string | null; last_name: string | null; company_name: string | null; user_name: string | null }>(
    db,
    sql`select a.id, a.type, a.summary, a.created_at, c.id as customer_id, c.first_name, c.last_name, c.company_name, u.name as user_name
        from activities a join customers c on c.id = a.customer_id left join users u on u.id = a.user_id
        where a.org_id = ${f.orgId}::uuid ${f.locationIds === null ? sql`` : sql`and (c.location_id is null or ${inList("c.location_id", f.locationIds)})`}
        order by a.created_at desc limit ${limit}`,
  );
  return list.map((r) => ({ id: r.id, type: r.type, summary: r.summary, createdAt: new Date(r.created_at), customerId: r.customer_id, customer: { firstName: r.first_name, lastName: r.last_name, companyName: r.company_name }, user: r.user_name }));
}

const SERVICE_KIND_LABELS: Record<string, string> = { removal: "Tint removal", room: "Architectural film (by room)", service: "Custom service", addon: "Add-ons", surcharge: "Vehicle surcharges" };

export async function topServices(db: DbOrTx, f: DashFilters, p: Period, limit = 8) {
  const list = await rows<{ k: string; n: number; v: number }>(
    db,
    sql`select case when it.kind = 'film' and it.coverage_key is not null then it.coverage_key else it.kind end as k,
               count(distinct e.id)::int as n, coalesce(sum(it.total_cents), 0)::float8 as v
        from estimates e join estimate_items it on it.option_id = e.selected_option_id
        where e.org_id = ${f.orgId}::uuid and e.status in ('accepted','converted') and ${between("e.accepted_at", p)} and it.kind not in ('discount','adjustment') and ${estimateCond("e", f)}
        group by 1 order by 3 desc limit ${limit}`,
  );
  return list.map((r) => ({ key: r.k, label: SERVICE_KIND_LABELS[r.k] ?? coverageLabel(r.k), estimates: num(r.n), revenueCents: Math.round(num(r.v)) }));
}

export async function topFilms(db: DbOrTx, f: DashFilters, p: Period, limit = 8) {
  const list = await rows<{ id: string; name: string; technology: string; n: number; v: number }>(
    db,
    sql`select fp.id, fp.name, fp.technology, count(*)::int as n, coalesce(sum(o.subtotal_cents - o.discount_cents), 0)::float8 as v
        from estimates e join estimate_options o on o.id = e.selected_option_id join film_products fp on fp.id = o.film_product_id
        where e.org_id = ${f.orgId}::uuid and e.status in ('accepted','converted') and ${between("e.accepted_at", p)} and ${estimateCond("e", f)}
        group by fp.id, fp.name, fp.technology order by 5 desc limit ${limit}`,
  );
  return list.map((r) => ({ id: r.id, name: r.name, technology: r.technology, jobs: num(r.n), revenueCents: Math.round(num(r.v)) }));
}

export async function leadSourcePerformance(db: DbOrTx, f: DashFilters, p: Period) {
  const list = await rows<{ source: string; n: number; won: number; lost: number; v: number }>(
    db,
    sql`select l.source, count(*)::int as n, count(*) filter (where l.status = 'won')::int as won, count(*) filter (where l.status = 'lost')::int as lost,
               coalesce(sum(l.value_cents) filter (where l.status = 'won'), 0)::float8 as v
        from leads l where l.org_id = ${f.orgId}::uuid and ${between("l.created_at", p)} and ${leadCond("l", f)} group by l.source order by 2 desc`,
  );
  return list.map((r) => ({ source: r.source, leads: num(r.n), won: num(r.won), lost: num(r.lost), wonValueCents: Math.round(num(r.v)), winRate: ratio(num(r.won), num(r.n)) }));
}

export async function locationComparison(db: DbOrTx, f: DashFilters, p: Period) {
  const locs = await rows<{ id: string; name: string }>(db, sql`select id, name from locations where org_id = ${f.orgId}::uuid and ${inList("id", f.locationIds)} order by name`);
  const out = [];
  for (const l of locs) {
    const sub = { ...f, locationIds: [l.id] };
    const [rev, jc, atv] = [await revenue(db, sub, p), await jobCounts(db, sub, p), await averageTicket(db, sub, p)];
    out.push({ locationId: l.id, name: l.name, revenueCents: rev.netCents, payments: rev.count, jobsCompleted: jc.completed, avgTicketCents: atv.avgCents });
  }
  return out;
}

export async function employeePerformance(db: DbOrTx, f: DashFilters, p: Period) {
  const list = await rows<{ id: string; name: string; role_key: string; is_installer: boolean | null; jobs: number; labor: number; rev: number; est_won: number }>(
    db,
    sql`select u.id, u.name, u.role_key, ep.is_installer,
          (select count(distinct j.id)::int from jobs j join job_assignments ja on ja.job_id = j.id where ja.user_id = u.id and ${statusIn("j.status", COMPLETED_JOB_STATUSES)} and ${between("j.completed_at", p)} and ${inList("j.location_id", f.locationIds)}) as jobs,
          (select coalesce(sum(te.minutes), 0)::float8 from time_entries te where te.user_id = u.id and ${between("te.started_at", p)}) as labor,
          (select coalesce(sum(${jobPreTax("j")}), 0)::float8 from jobs j where ${statusIn("j.status", COMPLETED_JOB_STATUSES)} and ${between("j.completed_at", p)} and ${inList("j.location_id", f.locationIds)}
              and (exists (select 1 from job_assignments ja where ja.job_id = j.id and ja.user_id = u.id) or exists (select 1 from estimates ee where ee.id = j.estimate_id and ee.created_by = u.id))) as rev,
          (select count(*)::int from estimates e where e.created_by = u.id and e.status in ('accepted','converted') and ${between("e.accepted_at", p)}) as est_won
        from users u left join employee_profiles ep on ep.user_id = u.id
        where u.org_id = ${f.orgId}::uuid and u.kind = 'staff' and u.is_active ${f.employeeId ? sql`and u.id = ${f.employeeId}::uuid` : sql``}
          ${f.locationIds === null ? sql`` : sql`and (exists (select 1 from location_memberships lm where lm.user_id = u.id and ${inList("lm.location_id", f.locationIds)}) or u.role_key in (select key from roles r where r.org_id = u.org_id and r.all_locations))`}
        order by u.name`,
  );
  return list
    .map((r) => ({ userId: r.id, name: r.name, roleKey: r.role_key, isInstaller: Boolean(r.is_installer), jobsCompleted: num(r.jobs), laborMin: Math.round(num(r.labor)), attributedRevenueCents: Math.round(num(r.rev)), estimatesWon: num(r.est_won) }))
    .filter((r) => r.jobsCompleted || r.laborMin || r.attributedRevenueCents || r.estimatesWon);
}

export async function openWarrantyClaims(db: DbOrTx, f: DashFilters, limit = 6) {
  const list = await rows<{ id: string; number: string; status: string; issue_type: string; created_at: string | Date; customer_id: string; first_name: string | null; last_name: string | null; company_name: string | null }>(
    db,
    sql`select wc.id, wc.number, wc.status, wc.issue_type, wc.created_at, c.id as customer_id, c.first_name, c.last_name, c.company_name
        from warranty_claims wc join warranties w on w.id = wc.warranty_id join customers c on c.id = wc.customer_id
        where wc.org_id = ${f.orgId}::uuid and wc.status not in ('resolved','denied') ${f.locationIds === null ? sql`` : sql`and (w.location_id is null or ${inList("w.location_id", f.locationIds)})`}
        order by wc.created_at asc`,
  );
  return { total: list.length, items: list.slice(0, limit).map((r) => ({ id: r.id, number: r.number, status: r.status, issueType: r.issue_type, createdAt: new Date(r.created_at), customerId: r.customer_id, customer: { firstName: r.first_name, lastName: r.last_name, companyName: r.company_name } })) };
}

/** Staff who can be selected in the dashboard "employee" filter (installers and sales reps). */
export async function employeeOptions(db: DbOrTx, orgId: string) {
  const list = await rows<{ id: string; name: string; role_key: string }>(
    db,
    sql`select u.id, u.name, u.role_key from users u left join employee_profiles ep on ep.user_id = u.id
        where u.org_id = ${orgId}::uuid and u.kind = 'staff' and u.is_active and (ep.is_installer or u.role_key in ('sales','manager')) order by u.name`,
  );
  return list.map((r) => ({ value: r.id, label: `${r.name} (${r.role_key === "sales" ? "sales" : r.role_key === "manager" ? "manager" : "installer"})` }));
}
