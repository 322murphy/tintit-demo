import { sql } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import type { Permission } from "@/lib/auth/permissions";
import { addDaysToKey, zonedDateKey } from "@/lib/dates";
import { titleCase } from "@/lib/utils";
import { stockSummary } from "./inventory";
import * as D from "./dashboard";

/**
 * Report catalog. Each report is a typed function of (filters, period) that
 * returns columns + rows (money in integer cents) and a written definition of
 * what is counted. Calculations reuse lib/services/dashboard.ts.
 */

export type CellFormat = "money" | "number" | "percent" | "minutes" | "date" | "text" | "decimal";
export type ReportColumn = { key: string; label: string; format?: CellFormat; href?: (row: ReportRow) => string | null };
export type ReportRow = Record<string, string | number | null>;
export type ReportResult = {
  columns: ReportColumn[];
  rows: ReportRow[];
  totals?: ReportRow;
  chart?: { type: "bar" | "area"; labelKey: string; valueKey: string; format: "money" | "number" | "percent" | "minutes"; label: string };
  notes?: string[];
  snapshot?: boolean;
};
export type ReportDef = {
  key: string;
  title: string;
  group: "Sales" | "Customers & marketing" | "Operations" | "Inventory" | "Finance";
  description: string;
  definition: string;
  perm: Permission[];
  run: (db: DbOrTx, f: D.DashFilters, p: D.ResolvedPeriod) => Promise<ReportResult>;
};

const { rows, inList, between, statusIn, num } = D;
const pct = (n: number, d: number) => (d > 0 ? n / d : null);
const sum = (list: ReportRow[], key: string) => list.reduce((s, r) => s + num(r[key]), 0);

async function revenueBuckets(db: DbOrTx, f: D.DashFilters, p: D.ResolvedPeriod): Promise<ReportResult> {
  const bucket = p.days <= 31 ? "day" : p.days <= 180 ? "week" : "month";
  const pay = await rows<{ k: string; n: number; gross: number; fees: number }>(
    db,
    sql`select to_char(date_trunc(${bucket}, py.received_at at time zone ${f.tz}), 'YYYY-MM-DD') as k, count(*)::int as n, sum(py.amount_cents)::float8 as gross, sum(py.fee_cents)::float8 as fees
        from payments py where py.org_id = ${f.orgId}::uuid and ${statusIn("py.status", D.RECEIVED_PAYMENT_STATUSES)} and ${between("py.received_at", p)} and ${D.paymentCond("py", f)} group by 1`,
  );
  const ref = await rows<{ k: string; v: number }>(
    db,
    sql`select to_char(date_trunc(${bucket}, rf.created_at at time zone ${f.tz}), 'YYYY-MM-DD') as k, sum(rf.amount_cents)::float8 as v
        from refunds rf join payments py on py.id = rf.payment_id where rf.org_id = ${f.orgId}::uuid and rf.status = 'succeeded' and ${between("rf.created_at", p)} and ${D.paymentCond("py", f)} group by 1`,
  );
  const keys: string[] = [];
  const first = bucket === "day" ? p.fromKey : bucket === "week" ? addDaysToKey(p.fromKey, -((new Date(`${p.fromKey}T12:00:00Z`).getUTCDay() + 6) % 7)) : `${p.fromKey.slice(0, 7)}-01`;
  for (let k = first; k <= p.toKey; ) {
    keys.push(k);
    if (bucket === "month") {
      const [y, m] = k.split("-").map(Number);
      k = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01`;
    } else k = addDaysToKey(k, bucket === "day" ? 1 : 7);
  }
  const fmt = new Intl.DateTimeFormat("en-US", bucket === "month" ? { month: "short", year: "numeric", timeZone: "UTC" } : { month: "short", day: "numeric", timeZone: "UTC" });
  const out = keys.map((k) => {
    const g = pay.find((r) => r.k === k);
    const refunds = Math.round(num(ref.find((r) => r.k === k)?.v));
    const gross = Math.round(num(g?.gross));
    return { period: (bucket === "week" ? "Week of " : "") + fmt.format(new Date(`${k}T12:00:00Z`)), payments: num(g?.n), gross, refunds, fees: Math.round(num(g?.fees)), net: gross - refunds };
  });
  return {
    columns: [
      { key: "period", label: bucket === "day" ? "Day" : bucket === "week" ? "Week" : "Month" },
      { key: "payments", label: "Payments", format: "number" },
      { key: "gross", label: "Collected", format: "money" },
      { key: "refunds", label: "Refunds", format: "money" },
      { key: "fees", label: "Fees", format: "money" },
      { key: "net", label: "Net revenue", format: "money" },
    ],
    rows: out,
    totals: { period: "Total", payments: sum(out, "payments"), gross: sum(out, "gross"), refunds: sum(out, "refunds"), fees: sum(out, "fees"), net: sum(out, "net") },
    chart: { type: "bar", labelKey: "period", valueKey: "net", format: "money", label: "Net revenue" },
  };
}

async function appointmentOutcome(db: DbOrTx, f: D.DashFilters, p: D.ResolvedPeriod, status: "cancelled" | "no_show"): Promise<ReportResult> {
  const list = await rows<{ name: string; total: number; hit: number }>(
    db,
    sql`select l.name, count(*)::int as total, count(*) filter (where a.status = ${status})::int as hit
        from appointments a join locations l on l.id = a.location_id
        where a.org_id = ${f.orgId}::uuid and a.status not in ('hold','expired') and ${between("a.starts_at", p)} and ${D.apptCond("a", f)} group by l.name order by l.name`,
  );
  const out = list.map((r) => ({ location: r.name, total: num(r.total), hit: num(r.hit), rate: pct(num(r.hit), num(r.total)) }));
  const label = status === "cancelled" ? "Cancelled" : "No-shows";
  return {
    columns: [
      { key: "location", label: "Location" },
      { key: "total", label: "Appointments", format: "number" },
      { key: "hit", label: label, format: "number" },
      { key: "rate", label: `${label} rate`, format: "percent" },
    ],
    rows: out,
    totals: { location: "All", total: sum(out, "total"), hit: sum(out, "hit"), rate: pct(sum(out, "hit"), sum(out, "total")) },
    chart: { type: "bar", labelKey: "location", valueKey: "rate", format: "percent", label: `${label} rate` },
  };
}

export const REPORTS: ReportDef[] = [
  {
    key: "sales-by-period",
    title: "Sales by period",
    group: "Sales",
    description: "Cash collected, refunds, fees and net revenue per day, week or month.",
    definition: `${D.METRIC_DEFINITIONS.revenue} Buckets are days for ranges up to 31 days, weeks up to 180 days, otherwise months.`,
    perm: ["payments.view"],
    run: revenueBuckets,
  },
  {
    key: "sales-by-location",
    title: "Sales by location",
    group: "Sales",
    description: "Net revenue, completed jobs and average ticket for each studio.",
    definition: `Revenue: ${D.METRIC_DEFINITIONS.revenue} Jobs: ${D.METRIC_DEFINITIONS.completedJobs} Average ticket: ${D.METRIC_DEFINITIONS.avgTicket}`,
    perm: ["payments.view"],
    run: async (db, f, p) => {
      const list = await D.locationComparison(db, f, p);
      const out = list.map((l) => ({ location: l.name, revenue: l.revenueCents, payments: l.payments, jobs: l.jobsCompleted, avgTicket: l.avgTicketCents }));
      return {
        columns: [
          { key: "location", label: "Location" },
          { key: "revenue", label: "Net revenue", format: "money" },
          { key: "payments", label: "Payments", format: "number" },
          { key: "jobs", label: "Jobs completed", format: "number" },
          { key: "avgTicket", label: "Avg ticket", format: "money" },
        ],
        rows: out,
        totals: { location: "Total", revenue: sum(out, "revenue"), payments: sum(out, "payments"), jobs: sum(out, "jobs"), avgTicket: null },
        chart: { type: "bar", labelKey: "location", valueKey: "revenue", format: "money", label: "Net revenue" },
      };
    },
  },
  {
    key: "sales-by-service",
    title: "Sales by service",
    group: "Sales",
    description: "Accepted value by coverage area or service type.",
    definition: "Line items of the selected option on estimates accepted in the period (Accepted or Converted), grouped by coverage (film lines) or line kind. Discounts and minimum-order adjustments are excluded, so totals are gross of discounts and before tax.",
    perm: ["estimates.view"],
    run: async (db, f, p) => {
      const list = await D.topServices(db, f, p, 100);
      const total = list.reduce((s, x) => s + x.revenueCents, 0);
      const out = list.map((s) => ({ service: s.label, estimates: s.estimates, revenue: s.revenueCents, share: pct(s.revenueCents, total) }));
      return {
        columns: [
          { key: "service", label: "Service / coverage" },
          { key: "estimates", label: "Accepted estimates", format: "number" },
          { key: "revenue", label: "Accepted value", format: "money" },
          { key: "share", label: "Share", format: "percent" },
        ],
        rows: out,
        totals: { service: "Total", estimates: null, revenue: total, share: total ? 1 : null },
        chart: { type: "bar", labelKey: "service", valueKey: "revenue", format: "money", label: "Accepted value" },
      };
    },
  },
  {
    key: "sales-by-employee",
    title: "Sales by employee",
    group: "Sales",
    description: "Jobs completed, labor logged, estimates won and attributed revenue per person.",
    definition: "Jobs: completed jobs in the period where the employee is assigned. Labor: time-entry minutes started in the period. Estimates won: estimates the employee created that were accepted in the period. Attributed revenue: pre-tax price of completed jobs in the period where the employee is assigned or created the estimate (a job can be attributed to both the installer and the sales rep).",
    perm: ["financials.view"],
    run: async (db, f, p) => {
      const list = await D.employeePerformance(db, f, p);
      const out = list.map((e) => ({ employee: e.name, role: titleCase(e.roleKey), jobs: e.jobsCompleted, labor: e.laborMin, estimates: e.estimatesWon, revenue: e.attributedRevenueCents, userId: e.userId }));
      return {
        columns: [
          { key: "employee", label: "Employee", href: (r) => `/admin/employees/${r.userId}` },
          { key: "role", label: "Role" },
          { key: "jobs", label: "Jobs completed", format: "number" },
          { key: "labor", label: "Labor logged", format: "minutes" },
          { key: "estimates", label: "Estimates won", format: "number" },
          { key: "revenue", label: "Attributed revenue", format: "money" },
        ],
        rows: out,
        chart: { type: "bar", labelKey: "employee", valueKey: "revenue", format: "money", label: "Attributed revenue" },
      };
    },
  },
  {
    key: "sales-by-film",
    title: "Sales by film product",
    group: "Sales",
    description: "Which films customers choose and the value they represent.",
    definition: "Estimates accepted in the period grouped by the film of the selected option. Value = option subtotal − discounts (before tax).",
    perm: ["estimates.view"],
    run: async (db, f, p) => {
      const list = await D.topFilms(db, f, p, 100);
      const total = list.reduce((s, x) => s + x.revenueCents, 0);
      const out = list.map((x) => ({ film: x.name, technology: titleCase(x.technology), jobs: x.jobs, revenue: x.revenueCents, avg: x.jobs ? Math.round(x.revenueCents / x.jobs) : null, share: pct(x.revenueCents, total) }));
      return {
        columns: [
          { key: "film", label: "Film" },
          { key: "technology", label: "Technology" },
          { key: "jobs", label: "Accepted", format: "number" },
          { key: "revenue", label: "Value (pre-tax)", format: "money" },
          { key: "avg", label: "Average", format: "money" },
          { key: "share", label: "Share", format: "percent" },
        ],
        rows: out,
        totals: { film: "Total", technology: null, jobs: sum(out, "jobs"), revenue: total, avg: null, share: total ? 1 : null },
        chart: { type: "bar", labelKey: "film", valueKey: "revenue", format: "money", label: "Value" },
      };
    },
  },
  {
    key: "lead-sources",
    title: "Lead source performance",
    group: "Customers & marketing",
    description: "Leads, wins and won value by source.",
    definition: "Leads created in the period grouped by source. Won/lost = current lead status. Won value = value of won leads (set to the accepted option total when the estimate is accepted). Win rate = won ÷ leads created.",
    perm: ["leads.view"],
    run: async (db, f, p) => {
      const list = await D.leadSourcePerformance(db, f, p);
      const out = list.map((s) => ({ source: titleCase(s.source), leads: s.leads, won: s.won, lost: s.lost, open: s.leads - s.won - s.lost, winRate: s.winRate, value: s.wonValueCents }));
      return {
        columns: [
          { key: "source", label: "Source" },
          { key: "leads", label: "Leads", format: "number" },
          { key: "won", label: "Won", format: "number" },
          { key: "lost", label: "Lost", format: "number" },
          { key: "open", label: "Open", format: "number" },
          { key: "winRate", label: "Win rate", format: "percent" },
          { key: "value", label: "Won value", format: "money" },
        ],
        rows: out,
        totals: { source: "Total", leads: sum(out, "leads"), won: sum(out, "won"), lost: sum(out, "lost"), open: sum(out, "open"), winRate: pct(sum(out, "won"), sum(out, "leads")), value: sum(out, "value") },
        chart: { type: "bar", labelKey: "source", valueKey: "leads", format: "number", label: "Leads" },
      };
    },
  },
  {
    key: "estimate-conversion",
    title: "Estimate conversion",
    group: "Sales",
    description: "Sent vs accepted estimates by salesperson.",
    definition: D.METRIC_DEFINITIONS.conversion + " Grouped by the staff member who created the estimate (online instant quotes show as “Online / self-serve”).",
    perm: ["estimates.view"],
    run: async (db, f, p) => {
      const list = await rows<{ name: string | null; sent: number; won: number; declined: number; open: number; expired: number; sent_v: number; won_v: number }>(
        db,
        sql`select u.name, count(*)::int as sent, count(*) filter (where e.status in ('accepted','converted'))::int as won, count(*) filter (where e.status = 'declined')::int as declined,
              count(*) filter (where e.status in ('sent','viewed'))::int as open, count(*) filter (where e.status = 'expired')::int as expired,
              coalesce(sum(e.total_cents), 0)::float8 as sent_v, coalesce(sum(e.total_cents) filter (where e.status in ('accepted','converted')), 0)::float8 as won_v
            from estimates e left join users u on u.id = e.created_by where e.org_id = ${f.orgId}::uuid and ${between("e.sent_at", p)} and ${D.estimateCond("e", f)} group by u.name order by 2 desc`,
      );
      const out = list.map((r) => ({ rep: r.name ?? "Online / self-serve", sent: num(r.sent), won: num(r.won), declined: num(r.declined), open: num(r.open), expired: num(r.expired), rate: pct(num(r.won), num(r.sent)), sentValue: Math.round(num(r.sent_v)), wonValue: Math.round(num(r.won_v)) }));
      return {
        columns: [
          { key: "rep", label: "Created by" },
          { key: "sent", label: "Sent", format: "number" },
          { key: "won", label: "Accepted", format: "number" },
          { key: "declined", label: "Declined", format: "number" },
          { key: "open", label: "Still open", format: "number" },
          { key: "expired", label: "Expired", format: "number" },
          { key: "rate", label: "Conversion", format: "percent" },
          { key: "sentValue", label: "Sent value", format: "money" },
          { key: "wonValue", label: "Accepted value", format: "money" },
        ],
        rows: out,
        totals: { rep: "Total", sent: sum(out, "sent"), won: sum(out, "won"), declined: sum(out, "declined"), open: sum(out, "open"), expired: sum(out, "expired"), rate: pct(sum(out, "won"), sum(out, "sent")), sentValue: sum(out, "sentValue"), wonValue: sum(out, "wonValue") },
        chart: { type: "bar", labelKey: "rep", valueKey: "rate", format: "percent", label: "Conversion" },
      };
    },
  },
  {
    key: "customer-retention",
    title: "Customer retention",
    group: "Customers & marketing",
    description: "Repeat-customer rate and returning customers in the period.",
    definition: `${D.METRIC_DEFINITIONS.repeatRate} Returning in period = customers with a job completed in the period who also had an earlier completed job. New in period = their first completed job falls in the period.`,
    perm: ["customers.view"],
    run: async (db, f, p) => {
      const [r] = await rows<{ one: number; two: number; three: number; ret: number; first: number }>(
        db,
        sql`with done as (select j.customer_id, j.completed_at from jobs j where j.org_id = ${f.orgId}::uuid and ${statusIn("j.status", D.COMPLETED_JOB_STATUSES)} and ${inList("j.location_id", f.locationIds)} and ${D.jobCond("j", f)}),
                 per as (select customer_id, count(*) as n, min(completed_at) as first_at from done group by customer_id),
                 inp as (select distinct customer_id from done where ${between("completed_at", p)})
            select count(*) filter (where n = 1)::int as one, count(*) filter (where n = 2)::int as two, count(*) filter (where n >= 3)::int as three,
              (select count(*)::int from inp join per using (customer_id) where per.first_at < ${D.ts(p.from)}) as ret,
              (select count(*)::int from inp join per using (customer_id) where per.first_at >= ${D.ts(p.from)}) as first
            from per`,
      );
      const total = num(r?.one) + num(r?.two) + num(r?.three);
      const out = [
        { segment: "Customers with 1 completed job", customers: num(r?.one), share: pct(num(r?.one), total) },
        { segment: "Customers with 2 completed jobs", customers: num(r?.two), share: pct(num(r?.two), total) },
        { segment: "Customers with 3+ completed jobs", customers: num(r?.three), share: pct(num(r?.three), total) },
        { segment: "Returning customers served in period", customers: num(r?.ret), share: pct(num(r?.ret), num(r?.ret) + num(r?.first)) },
        { segment: "First-time customers served in period", customers: num(r?.first), share: pct(num(r?.first), num(r?.ret) + num(r?.first)) },
      ];
      return {
        columns: [
          { key: "segment", label: "Segment" },
          { key: "customers", label: "Customers", format: "number" },
          { key: "share", label: "Share", format: "percent" },
        ],
        rows: out,
        notes: [`Repeat-customer rate (all time): ${total ? (((num(r?.two) + num(r?.three)) / total) * 100).toFixed(1) : "0"}% of ${total} customers with a completed job.`],
      };
    },
  },
  {
    key: "revenue-per-appointment",
    title: "Revenue per appointment",
    group: "Operations",
    description: "Average pre-tax job value per completed install appointment.",
    definition: "Completed install / mobile-install appointments starting in the period that are linked to a job. Revenue = the job's pre-tax price (final invoice subtotal − discounts, falling back to the accepted option). Average = revenue ÷ appointments.",
    perm: ["financials.view"],
    run: async (db, f, p) => {
      const list = await rows<{ name: string; n: number; rev: number; minutes: number }>(
        db,
        sql`select l.name, count(*)::int as n, coalesce(sum(${D.jobPreTax("j")}), 0)::float8 as rev, coalesce(sum(extract(epoch from (a.ends_at - a.starts_at)) / 60), 0)::float8 as minutes
            from appointments a join locations l on l.id = a.location_id join jobs j on j.id = a.job_id
            where a.org_id = ${f.orgId}::uuid and a.status = 'completed' and a.kind in ('install','mobile_install') and ${between("a.starts_at", p)} and ${D.apptCond("a", f)}
            group by l.name order by l.name`,
      );
      const out = list.map((r) => ({ location: r.name, appointments: num(r.n), revenue: Math.round(num(r.rev)), avg: num(r.n) ? Math.round(num(r.rev) / num(r.n)) : null, perHour: num(r.minutes) ? Math.round(num(r.rev) / (num(r.minutes) / 60)) : null }));
      const tA = sum(out, "appointments");
      const tR = sum(out, "revenue");
      return {
        columns: [
          { key: "location", label: "Location" },
          { key: "appointments", label: "Completed appointments", format: "number" },
          { key: "revenue", label: "Revenue (pre-tax)", format: "money" },
          { key: "avg", label: "Per appointment", format: "money" },
          { key: "perHour", label: "Per booked hour", format: "money" },
        ],
        rows: out,
        totals: { location: "All", appointments: tA, revenue: tR, avg: tA ? Math.round(tR / tA) : null, perHour: null },
        chart: { type: "bar", labelKey: "location", valueKey: "avg", format: "money", label: "Per appointment" },
      };
    },
  },
  {
    key: "cancellation-rate",
    title: "Cancellation rate",
    group: "Operations",
    description: "Share of appointments cancelled, by location.",
    definition: "Appointments starting in the period (excluding unconfirmed holds and expired holds). Rate = cancelled ÷ all such appointments.",
    perm: ["calendar.view"],
    run: (db, f, p) => appointmentOutcome(db, f, p, "cancelled"),
  },
  {
    key: "no-show-rate",
    title: "No-show rate",
    group: "Operations",
    description: "Share of appointments marked no-show, by location.",
    definition: "Appointments starting in the period (excluding unconfirmed holds and expired holds). Rate = no-shows ÷ all such appointments.",
    perm: ["calendar.view"],
    run: (db, f, p) => appointmentOutcome(db, f, p, "no_show"),
  },
  {
    key: "material-consumption",
    title: "Material consumption",
    group: "Inventory",
    description: "Film and supplies consumed on jobs, with cost.",
    definition: "Inventory ledger transactions of type “consume” created in the period, grouped by item. Cost = ledger cost (roll cost per foot when a roll is used). Waste is reported separately.",
    perm: ["inventory.view"],
    run: async (db, f, p) => {
      const list = await rows<{ name: string; sku: string; unit: string; qty: number; cost: number; jobs: number }>(
        db,
        sql`select i.name, i.sku, i.unit, coalesce(-sum(t.quantity), 0)::float8 as qty, coalesce(-sum(t.total_cost_cents), 0)::float8 as cost, count(distinct t.job_id)::int as jobs
            from inventory_transactions t join inventory_items i on i.id = t.item_id
            where t.org_id = ${f.orgId}::uuid and t.type = 'consume' and ${between("t.created_at", p)} and ${inList("t.location_id", f.locationIds)} group by i.name, i.sku, i.unit order by 5 desc`,
      );
      const out = list.map((r) => ({ item: r.name, sku: r.sku, qty: Math.round(num(r.qty) * 10) / 10, unit: r.unit, jobs: num(r.jobs), cost: Math.round(num(r.cost)) }));
      return {
        columns: [
          { key: "item", label: "Item" },
          { key: "sku", label: "SKU" },
          { key: "qty", label: "Quantity", format: "decimal" },
          { key: "unit", label: "Unit" },
          { key: "jobs", label: "Jobs", format: "number" },
          { key: "cost", label: "Cost", format: "money" },
        ],
        rows: out,
        totals: { item: "Total", sku: null, qty: null, unit: null, jobs: null, cost: sum(out, "cost") },
        chart: { type: "bar", labelKey: "item", valueKey: "cost", format: "money", label: "Cost" },
      };
    },
  },
  {
    key: "material-waste",
    title: "Material waste",
    group: "Inventory",
    description: "Cutting waste and damaged stock as a share of usage.",
    definition: "Ledger transactions of type “waste” or “damage” in the period, grouped by item. Waste % = wasted quantity ÷ (consumed + wasted) for the same item and period.",
    perm: ["inventory.view"],
    run: async (db, f, p) => {
      const list = await rows<{ name: string; unit: string; used: number; waste: number; damage: number; cost: number }>(
        db,
        sql`select i.name, i.unit, coalesce(-sum(t.quantity) filter (where t.type = 'consume'), 0)::float8 as used,
              coalesce(-sum(t.quantity) filter (where t.type = 'waste'), 0)::float8 as waste, coalesce(-sum(t.quantity) filter (where t.type = 'damage'), 0)::float8 as damage,
              coalesce(-sum(t.total_cost_cents) filter (where t.type in ('waste','damage')), 0)::float8 as cost
            from inventory_transactions t join inventory_items i on i.id = t.item_id
            where t.org_id = ${f.orgId}::uuid and t.type in ('consume','waste','damage') and ${between("t.created_at", p)} and ${inList("t.location_id", f.locationIds)}
            group by i.name, i.unit having sum(t.quantity) filter (where t.type in ('waste','damage')) is not null order by 6 desc`,
      );
      const out = list.map((r) => ({ item: r.name, unit: r.unit, used: Math.round(num(r.used) * 10) / 10, waste: Math.round(num(r.waste) * 10) / 10, damage: Math.round(num(r.damage) * 10) / 10, wastePct: pct(num(r.waste) + num(r.damage), num(r.used) + num(r.waste) + num(r.damage)), cost: Math.round(num(r.cost)) }));
      return {
        columns: [
          { key: "item", label: "Item" },
          { key: "unit", label: "Unit" },
          { key: "used", label: "Consumed", format: "decimal" },
          { key: "waste", label: "Cutting waste", format: "decimal" },
          { key: "damage", label: "Damaged", format: "decimal" },
          { key: "wastePct", label: "Waste %", format: "percent" },
          { key: "cost", label: "Waste cost", format: "money" },
        ],
        rows: out,
        totals: { item: "Total", unit: null, used: null, waste: null, damage: null, wastePct: null, cost: sum(out, "cost") },
        chart: { type: "bar", labelKey: "item", valueKey: "wastePct", format: "percent", label: "Waste %" },
      };
    },
  },
  {
    key: "inventory-valuation",
    title: "Inventory valuation",
    group: "Inventory",
    description: "On-hand quantity and value by item and location (snapshot).",
    definition: "Snapshot now — the date range is ignored. On hand = sum of all ledger quantities for the item at the location. Value = sum of ledger costs (receipts at purchase cost minus consumption at cost), i.e. a running weighted cost.",
    perm: ["inventory.view"],
    run: async (db, f) => {
      const stock = await stockSummary(db, f.orgId, f.locationIds);
      const items = await rows<{ id: string; name: string; sku: string; unit: string; kind: string; unit_cost_cents: number; reorder_point: number }>(db, sql`select id, name, sku, unit, kind, unit_cost_cents, reorder_point from inventory_items where org_id = ${f.orgId}::uuid`);
      const locs = await rows<{ id: string; name: string }>(db, sql`select id, name from locations where org_id = ${f.orgId}::uuid`);
      const out = stock
        .map((s) => {
          const it = items.find((i) => i.id === s.itemId);
          return { item: it?.name ?? "—", sku: it?.sku ?? "", kind: titleCase(it?.kind ?? ""), location: locs.find((l) => l.id === s.locationId)?.name ?? "—", qty: Math.round(s.qty * 10) / 10, unit: it?.unit ?? "", value: Math.max(0, Math.round(s.value)), low: it && it.reorder_point > 0 && s.qty <= it.reorder_point ? "Below reorder point" : "" };
        })
        .sort((a, b) => b.value - a.value);
      return {
        columns: [
          { key: "item", label: "Item" },
          { key: "sku", label: "SKU" },
          { key: "kind", label: "Kind" },
          { key: "location", label: "Location" },
          { key: "qty", label: "On hand", format: "decimal" },
          { key: "unit", label: "Unit" },
          { key: "value", label: "Value", format: "money" },
          { key: "low", label: "Alert" },
        ],
        rows: out,
        totals: { item: "Total", sku: null, kind: null, location: null, qty: null, unit: null, value: sum(out, "value"), low: null },
        snapshot: true,
      };
    },
  },
  {
    key: "labor-utilization",
    title: "Labor utilization",
    group: "Operations",
    description: "Installer hours logged vs scheduled working hours.",
    definition: D.METRIC_DEFINITIONS.employeeUtilization,
    perm: ["jobs.view"],
    run: async (db, f, p) => {
      const u = await D.employeeUtilization(db, f, p);
      const out = u.installers.map((i) => ({ installer: i.name, scheduled: i.scheduledMin, logged: i.loggedMin, utilization: pct(i.loggedMin, i.scheduledMin), userId: i.userId }));
      return {
        columns: [
          { key: "installer", label: "Installer", href: (r) => `/admin/employees/${r.userId}` },
          { key: "scheduled", label: "Scheduled", format: "minutes" },
          { key: "logged", label: "Logged on jobs", format: "minutes" },
          { key: "utilization", label: "Utilization", format: "percent" },
        ],
        rows: out,
        totals: { installer: "All installers", scheduled: u.scheduledMin, logged: u.loggedMin, utilization: u.rate },
        chart: { type: "bar", labelKey: "installer", valueKey: "utilization", format: "percent", label: "Utilization" },
      };
    },
  },
  {
    key: "job-profitability",
    title: "Job profitability",
    group: "Finance",
    description: "Estimated vs actual labor, material and gross profit per completed job.",
    definition: `${D.METRIC_DEFINITIONS.actualGp} Estimated labor = job estimated labor minutes (from the accepted option). Margin = gross profit ÷ pre-tax revenue.`,
    perm: ["financials.view"],
    run: async (db, f, p) => {
      const list = await D.completedJobProfit(db, f, p);
      const out = list.map((j) => ({ job: j.number, title: j.title, completed: zonedDateKey(j.completedAt, f.tz), revenue: j.revenueCents, estLabor: j.estLaborMin, actLabor: j.laborMin, material: j.materialCents, labor: j.laborCents, gp: j.gpCents, margin: pct(j.gpCents, j.revenueCents), id: j.id }));
      const rev = sum(out, "revenue");
      const gp = sum(out, "gp");
      return {
        columns: [
          { key: "job", label: "Job", href: (r) => `/admin/jobs/${r.id}` },
          { key: "title", label: "Title" },
          { key: "completed", label: "Completed", format: "date" },
          { key: "revenue", label: "Revenue (pre-tax)", format: "money" },
          { key: "estLabor", label: "Est. labor", format: "minutes" },
          { key: "actLabor", label: "Actual labor", format: "minutes" },
          { key: "material", label: "Material", format: "money" },
          { key: "labor", label: "Labor cost", format: "money" },
          { key: "gp", label: "Gross profit", format: "money" },
          { key: "margin", label: "Margin", format: "percent" },
        ],
        rows: out,
        totals: { job: "Total", title: `${out.length} jobs`, completed: null, revenue: rev, estLabor: sum(out, "estLabor"), actLabor: sum(out, "actLabor"), material: sum(out, "material"), labor: sum(out, "labor"), gp, margin: pct(gp, rev) },
      };
    },
  },
  {
    key: "expense-summary",
    title: "Expense summary",
    group: "Finance",
    description: "Operating expenses by category.",
    definition: "Expenses with an incurred date in the period, grouped by category. When a single location is selected, company-wide (unallocated) expenses are excluded.",
    perm: ["financials.view"],
    run: async (db, f, p) => {
      const loc = f.locationIds === null ? sql`true` : inList("x.location_id", f.locationIds);
      const list = await rows<{ name: string; n: number; total: number }>(
        db,
        sql`select c.name, count(*)::int as n, sum(x.amount_cents)::float8 as total from expenses x join expense_categories c on c.id = x.category_id
            where x.org_id = ${f.orgId}::uuid and x.incurred_on >= ${p.fromKey}::date and x.incurred_on <= ${p.toKey}::date and ${loc} group by c.name order by 3 desc`,
      );
      const total = list.reduce((s, r) => s + num(r.total), 0);
      const out = list.map((r) => ({ category: r.name, entries: num(r.n), total: Math.round(num(r.total)), share: pct(num(r.total), total) }));
      return {
        columns: [
          { key: "category", label: "Category" },
          { key: "entries", label: "Entries", format: "number" },
          { key: "total", label: "Total", format: "money" },
          { key: "share", label: "Share", format: "percent" },
        ],
        rows: out,
        totals: { category: "Total", entries: sum(out, "entries"), total: Math.round(total), share: total ? 1 : null },
        chart: { type: "bar", labelKey: "category", valueKey: "total", format: "money", label: "Total" },
      };
    },
  },
  {
    key: "payment-history",
    title: "Payment history",
    group: "Finance",
    description: "Payments by method and provider.",
    definition: "Payments received in the period grouped by method and provider. Refunds are those issued against these payments (any date). Net = collected − refunds − processing fees.",
    perm: ["payments.view"],
    run: async (db, f, p) => {
      const list = await rows<{ method: string; provider: string; n: number; gross: number; fees: number; refunds: number }>(
        db,
        sql`select py.method, py.provider, count(*)::int as n, sum(py.amount_cents)::float8 as gross, sum(py.fee_cents)::float8 as fees,
              coalesce(sum((select coalesce(sum(r.amount_cents), 0) from refunds r where r.payment_id = py.id and r.status = 'succeeded')), 0)::float8 as refunds
            from payments py where py.org_id = ${f.orgId}::uuid and ${statusIn("py.status", D.RECEIVED_PAYMENT_STATUSES)} and ${between("py.received_at", p)} and ${D.paymentCond("py", f)}
            group by py.method, py.provider order by 4 desc`,
      );
      const out = list.map((r) => ({ method: r.method === "terminal" ? "Card terminal" : titleCase(r.method), provider: titleCase(r.provider), payments: num(r.n), gross: Math.round(num(r.gross)), refunds: Math.round(num(r.refunds)), fees: Math.round(num(r.fees)), net: Math.round(num(r.gross) - num(r.refunds) - num(r.fees)) }));
      return {
        columns: [
          { key: "method", label: "Method" },
          { key: "provider", label: "Provider" },
          { key: "payments", label: "Payments", format: "number" },
          { key: "gross", label: "Collected", format: "money" },
          { key: "refunds", label: "Refunded", format: "money" },
          { key: "fees", label: "Fees", format: "money" },
          { key: "net", label: "Net", format: "money" },
        ],
        rows: out,
        totals: { method: "Total", provider: null, payments: sum(out, "payments"), gross: sum(out, "gross"), refunds: sum(out, "refunds"), fees: sum(out, "fees"), net: sum(out, "net") },
        chart: { type: "bar", labelKey: "method", valueKey: "gross", format: "money", label: "Collected" },
        notes: ["See Payments for the individual transactions and CSV export."],
      };
    },
  },
  {
    key: "ar-aging",
    title: "Accounts receivable aging",
    group: "Finance",
    description: "Open balances by customer and days past due (snapshot).",
    definition: "Snapshot now — the date range is ignored. Open invoices (Unpaid, Sent, Partially paid, Overdue) with a balance, bucketed by days past the due date. Balance = total − paid − credited.",
    perm: ["invoices.view"],
    run: async (db, f) => {
      const list = await rows<{ customer_id: string; first_name: string | null; last_name: string | null; company_name: string | null; cur: number; b30: number; b60: number; b90: number; b90p: number; n: number }>(
        db,
        sql`select c.id as customer_id, c.first_name, c.last_name, c.company_name, count(*)::int as n,
              coalesce(sum(b) filter (where d is null or d <= 0), 0)::float8 as cur, coalesce(sum(b) filter (where d > 0 and d <= 30), 0)::float8 as b30,
              coalesce(sum(b) filter (where d > 30 and d <= 60), 0)::float8 as b60, coalesce(sum(b) filter (where d > 60 and d <= 90), 0)::float8 as b90, coalesce(sum(b) filter (where d > 90), 0)::float8 as b90p
            from (select i.customer_id, (i.total_cents - i.paid_cents - i.credited_cents) as b, extract(epoch from (now() - i.due_at)) / 86400 as d from invoices i
                  where i.org_id = ${f.orgId}::uuid and ${statusIn("i.status", D.OPEN_INVOICE_STATUSES)} and i.total_cents - i.paid_cents - i.credited_cents > 0 and ${D.invoiceCond("i", f)}) t
            join customers c on c.id = t.customer_id group by c.id, c.first_name, c.last_name, c.company_name order by (sum(b)) desc`,
      );
      const out = list.map((r) => {
        const v = [r.cur, r.b30, r.b60, r.b90, r.b90p].map((x) => Math.round(num(x)));
        return { customer: [r.first_name, r.last_name].filter(Boolean).join(" ") || r.company_name || "—", invoices: num(r.n), current: v[0], d30: v[1], d60: v[2], d90: v[3], d90p: v[4], total: v.reduce((a, b) => a + b, 0), customerId: r.customer_id };
      });
      return {
        columns: [
          { key: "customer", label: "Customer", href: (r) => `/admin/customers/${r.customerId}` },
          { key: "invoices", label: "Invoices", format: "number" },
          { key: "current", label: "Current", format: "money" },
          { key: "d30", label: "1–30", format: "money" },
          { key: "d60", label: "31–60", format: "money" },
          { key: "d90", label: "61–90", format: "money" },
          { key: "d90p", label: "90+", format: "money" },
          { key: "total", label: "Total", format: "money" },
        ],
        rows: out,
        totals: { customer: "Total", invoices: sum(out, "invoices"), current: sum(out, "current"), d30: sum(out, "d30"), d60: sum(out, "d60"), d90: sum(out, "d90"), d90p: sum(out, "d90p"), total: sum(out, "total") },
        snapshot: true,
      };
    },
  },
  {
    key: "discount-usage",
    title: "Discount usage",
    group: "Customers & marketing",
    description: "Promo codes: redemptions and the value given away.",
    definition: "Promo discount lines (“Promo CODE — …”) on the selected option of estimates accepted in the period, grouped by code; value = discount given. Redemptions (all time) = the discount's redemption counter, which increments when a quote applies the code. Package and fleet savings are not promo codes and are excluded.",
    perm: ["estimates.view"],
    run: async (db, f, p) => {
      const used = await rows<{ code: string; n: number; v: number }>(
        db,
        sql`select substring(it.description from 'Promo ([A-Z0-9_-]+)') as code, count(distinct e.id)::int as n, coalesce(-sum(it.total_cents), 0)::float8 as v
            from estimates e join estimate_items it on it.option_id = e.selected_option_id
            where e.org_id = ${f.orgId}::uuid and e.status in ('accepted','converted') and it.kind = 'discount' and it.description like 'Promo %' and ${between("e.accepted_at", p)} and ${D.estimateCond("e", f)} group by 1`,
      );
      const codes = await rows<{ code: string; name: string; kind: string; value: number; redemptions: number; max_redemptions: number | null; is_active: boolean }>(db, sql`select code, name, kind, value, redemptions, max_redemptions, is_active from discounts where org_id = ${f.orgId}::uuid order by code`);
      const out = codes.map((c) => {
        const u = used.find((x) => x.code === c.code);
        return { code: c.code, name: c.name, offer: c.kind === "percent" ? `${(c.value / 100).toFixed(0)}% off` : `$${(c.value / 100).toFixed(0)} off`, active: c.is_active ? "Active" : "Inactive", redemptions: num(c.redemptions), accepted: num(u?.n), given: Math.round(num(u?.v)) };
      });
      for (const u of used) if (!codes.some((c) => c.code === u.code)) out.push({ code: u.code ?? "?", name: "(deleted code)", offer: "—", active: "—", redemptions: 0, accepted: num(u.n), given: Math.round(num(u.v)) });
      return {
        columns: [
          { key: "code", label: "Code" },
          { key: "name", label: "Name" },
          { key: "offer", label: "Offer" },
          { key: "active", label: "Status" },
          { key: "redemptions", label: "Quote redemptions (all time)", format: "number" },
          { key: "accepted", label: "Accepted in period", format: "number" },
          { key: "given", label: "Discount given", format: "money" },
        ],
        rows: out,
        totals: { code: "Total", name: null, offer: null, active: null, redemptions: sum(out, "redemptions"), accepted: sum(out, "accepted"), given: sum(out, "given") },
      };
    },
  },
  {
    key: "referral-performance",
    title: "Referral performance",
    group: "Customers & marketing",
    description: "Referral-sourced leads and referrer activity.",
    definition: "Top: leads created in the period with source “referral” — count, won and won value. Rows: referral records created in the period grouped by referring customer, with converted count and rewards. Customers whose “referred by” is set are counted as referrals even without a referral record.",
    perm: ["customers.view"],
    run: async (db, f, p) => {
      const [leadStats] = await rows<{ n: number; won: number; v: number }>(
        db,
        sql`select count(*)::int as n, count(*) filter (where l.status = 'won')::int as won, coalesce(sum(l.value_cents) filter (where l.status = 'won'), 0)::float8 as v
            from leads l where l.org_id = ${f.orgId}::uuid and l.source = 'referral' and ${between("l.created_at", p)} and ${D.leadCond("l", f)}`,
      );
      const list = await rows<{ id: string; first_name: string | null; last_name: string | null; company_name: string | null; refs: number; converted: number; rewards: number; referred_customers: number }>(
        db,
        sql`select c.id, c.first_name, c.last_name, c.company_name,
              (select count(*)::int from referrals r where r.referrer_customer_id = c.id and ${between("r.created_at", p)}) as refs,
              (select count(*)::int from referrals r where r.referrer_customer_id = c.id and r.status in ('converted','rewarded') and ${between("r.created_at", p)}) as converted,
              (select coalesce(sum(r.reward_cents), 0)::float8 from referrals r where r.referrer_customer_id = c.id and r.status = 'rewarded' and ${between("r.created_at", p)}) as rewards,
              (select count(*)::int from customers rc where rc.referred_by_customer_id = c.id and ${between("rc.created_at", p)}) as referred_customers
            from customers c where c.org_id = ${f.orgId}::uuid and (exists (select 1 from referrals r where r.referrer_customer_id = c.id and ${between("r.created_at", p)}) or exists (select 1 from customers rc where rc.referred_by_customer_id = c.id and ${between("rc.created_at", p)}))
            order by 5 desc`,
      );
      const out = list.map((r) => ({ referrer: [r.first_name, r.last_name].filter(Boolean).join(" ") || r.company_name || "—", referrals: num(r.refs), customers: num(r.referred_customers), converted: num(r.converted), rewards: Math.round(num(r.rewards)), customerId: r.id }));
      return {
        columns: [
          { key: "referrer", label: "Referring customer", href: (r) => `/admin/customers/${r.customerId}` },
          { key: "referrals", label: "Referral records", format: "number" },
          { key: "customers", label: "Referred customers", format: "number" },
          { key: "converted", label: "Converted", format: "number" },
          { key: "rewards", label: "Rewards paid", format: "money" },
        ],
        rows: out,
        notes: [`Referral-source leads in period: ${num(leadStats?.n)} · won ${num(leadStats?.won)} · won value $${(num(leadStats?.v) / 100).toFixed(2)}.`],
      };
    },
  },
  {
    key: "marketing-attribution",
    title: "Marketing attribution",
    group: "Customers & marketing",
    description: "Leads, wins and value by UTM source and campaign.",
    definition: "Leads created in the period grouped by UTM source (falling back to the lead source) and campaign (UTM campaign or the lead's campaign field). Won value = value of won leads. This is last-touch attribution from the lead record — no ad-platform data is imported.",
    perm: ["leads.view"],
    run: async (db, f, p) => {
      const list = await rows<{ src: string; campaign: string | null; n: number; won: number; v: number }>(
        db,
        sql`select coalesce(nullif(l.utm->>'utm_source', ''), nullif(l.utm->>'source', ''), l.source) as src, coalesce(nullif(l.utm->>'utm_campaign', ''), nullif(l.utm->>'campaign', ''), l.campaign) as campaign,
              count(*)::int as n, count(*) filter (where l.status = 'won')::int as won, coalesce(sum(l.value_cents) filter (where l.status = 'won'), 0)::float8 as v
            from leads l where l.org_id = ${f.orgId}::uuid and ${between("l.created_at", p)} and ${D.leadCond("l", f)} group by 1, 2 order by 3 desc`,
      );
      const out = list.map((r) => ({ source: titleCase(r.src), campaign: r.campaign ?? "(none)", leads: num(r.n), won: num(r.won), winRate: pct(num(r.won), num(r.n)), value: Math.round(num(r.v)) }));
      return {
        columns: [
          { key: "source", label: "Source" },
          { key: "campaign", label: "Campaign" },
          { key: "leads", label: "Leads", format: "number" },
          { key: "won", label: "Won", format: "number" },
          { key: "winRate", label: "Win rate", format: "percent" },
          { key: "value", label: "Won value", format: "money" },
        ],
        rows: out,
        totals: { source: "Total", campaign: null, leads: sum(out, "leads"), won: sum(out, "won"), winRate: pct(sum(out, "won"), sum(out, "leads")), value: sum(out, "value") },
        chart: { type: "bar", labelKey: "source", valueKey: "leads", format: "number", label: "Leads" },
      };
    },
  },
  {
    key: "warranty-claims",
    title: "Warranty claim frequency",
    group: "Operations",
    description: "Claims by issue type and outcome, relative to warranties issued.",
    definition: "Claims submitted in the period grouped by issue type and current status. Claim frequency = claims submitted in the period ÷ warranties issued in the period (installed date in range), shown in the notes.",
    perm: ["warranties.view"],
    run: async (db, f, p) => {
      const loc = f.locationIds === null ? sql`true` : sql`(w.location_id is null or ${inList("w.location_id", f.locationIds)})`;
      const list = await rows<{ issue_type: string; n: number; open: number; approved: number; denied: number; resolved: number }>(
        db,
        sql`select wc.issue_type, count(*)::int as n, count(*) filter (where wc.status not in ('resolved','denied','approved'))::int as open, count(*) filter (where wc.status = 'approved')::int as approved,
              count(*) filter (where wc.status = 'denied')::int as denied, count(*) filter (where wc.status = 'resolved')::int as resolved
            from warranty_claims wc join warranties w on w.id = wc.warranty_id where wc.org_id = ${f.orgId}::uuid and ${between("wc.created_at", p)} and ${loc} group by wc.issue_type order by 2 desc`,
      );
      const [w] = await rows<{ n: number }>(db, sql`select count(*)::int as n from warranties w where w.org_id = ${f.orgId}::uuid and w.installed_on >= ${p.fromKey}::date and w.installed_on <= ${p.toKey}::date and ${loc}`);
      const out = list.map((r) => ({ issue: r.issue_type, claims: num(r.n), open: num(r.open), approved: num(r.approved), denied: num(r.denied), resolved: num(r.resolved) }));
      const claims = sum(out, "claims");
      return {
        columns: [
          { key: "issue", label: "Issue type" },
          { key: "claims", label: "Claims", format: "number" },
          { key: "open", label: "Open", format: "number" },
          { key: "approved", label: "Approved", format: "number" },
          { key: "denied", label: "Denied", format: "number" },
          { key: "resolved", label: "Resolved", format: "number" },
        ],
        rows: out,
        totals: { issue: "Total", claims, open: sum(out, "open"), approved: sum(out, "approved"), denied: sum(out, "denied"), resolved: sum(out, "resolved") },
        notes: [`Warranties issued in period: ${num(w?.n)} · claim frequency ${num(w?.n) ? ((claims / num(w?.n)) * 100).toFixed(1) : "—"}${num(w?.n) ? "%" : ""}.`],
      };
    },
  },
  {
    key: "fleet-performance",
    title: "Fleet account performance",
    group: "Sales",
    description: "Jobs, billing and balances for dealer and fleet accounts.",
    definition: "Per fleet/dealer account: jobs completed in the period, pre-tax value of those jobs, amounts invoiced (issued in period, excluding void), open balance now, and vehicles on file.",
    perm: ["fleet.view"],
    run: async (db, f, p) => {
      const list = await rows<{ id: string; name: string; type: string; status: string; jobs: number; value: number; invoiced: number; open: number; vehicles: number; terms: number }>(
        db,
        sql`select fa.id, fa.name, fa.type, fa.status, fa.payment_terms_days as terms,
              (select count(*)::int from jobs j where j.fleet_account_id = fa.id and ${statusIn("j.status", D.COMPLETED_JOB_STATUSES)} and ${between("j.completed_at", p)} and ${inList("j.location_id", f.locationIds)}) as jobs,
              (select coalesce(sum(${D.jobPreTax("j")}), 0)::float8 from jobs j where j.fleet_account_id = fa.id and ${statusIn("j.status", D.COMPLETED_JOB_STATUSES)} and ${between("j.completed_at", p)} and ${inList("j.location_id", f.locationIds)}) as value,
              (select coalesce(sum(i.total_cents), 0)::float8 from invoices i where i.fleet_account_id = fa.id and i.status <> 'void' and ${between("i.issued_at", p)}) as invoiced,
              (select coalesce(sum(i.total_cents - i.paid_cents - i.credited_cents), 0)::float8 from invoices i where i.fleet_account_id = fa.id and ${statusIn("i.status", D.OPEN_INVOICE_STATUSES)}) as open,
              (select count(*)::int from vehicles v where v.fleet_account_id = fa.id) as vehicles
            from fleet_accounts fa where fa.org_id = ${f.orgId}::uuid order by fa.name`,
      );
      const out = list.map((r) => ({ account: r.name, type: titleCase(r.type), status: titleCase(r.status), terms: `Net ${r.terms}`, vehicles: num(r.vehicles), jobs: num(r.jobs), value: Math.round(num(r.value)), invoiced: Math.round(num(r.invoiced)), open: Math.round(num(r.open)), id: r.id }));
      return {
        columns: [
          { key: "account", label: "Account", href: (r) => `/admin/fleet/${r.id}` },
          { key: "type", label: "Type" },
          { key: "status", label: "Status" },
          { key: "terms", label: "Terms" },
          { key: "vehicles", label: "Vehicles", format: "number" },
          { key: "jobs", label: "Jobs completed", format: "number" },
          { key: "value", label: "Job value (pre-tax)", format: "money" },
          { key: "invoiced", label: "Invoiced", format: "money" },
          { key: "open", label: "Open balance", format: "money" },
        ],
        rows: out,
        totals: { account: "Total", type: null, status: null, terms: null, vehicles: sum(out, "vehicles"), jobs: sum(out, "jobs"), value: sum(out, "value"), invoiced: sum(out, "invoiced"), open: sum(out, "open") },
      };
    },
  },
];

export const REPORT_GROUPS = ["Sales", "Customers & marketing", "Operations", "Inventory", "Finance"] as const;

export function getReport(key: string) {
  return REPORTS.find((r) => r.key === key) ?? null;
}

/** Plain-text cell value for CSV (money as dollars, percent as %, minutes as hours). */
export function csvValue(v: string | number | null, format?: CellFormat) {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (format === "money") return (v / 100).toFixed(2);
  if (format === "percent") return `${(v * 100).toFixed(1)}%`;
  if (format === "minutes") return (v / 60).toFixed(2);
  return String(v);
}
