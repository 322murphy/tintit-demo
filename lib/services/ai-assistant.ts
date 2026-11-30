import { and, desc, eq, gte, ilike, isNull, or, sql } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import { aiLogs, conversations, customers, estimates, invoices, jobs, locations, messages, vehicles } from "@/lib/db/schema";
import { hasPermission, type Permission } from "@/lib/auth/permissions";
import { phrase, aiProvider } from "@/lib/integrations/ai";
import { getSettings } from "@/lib/settings";
import { getAvailability } from "./booking";
import { addDaysToKey, formatInTz, relativeTime, startOfZonedDay, zonedDateKey, zonedParts } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { customerName, titleCase, vehicleLabel } from "@/lib/utils";
import * as D from "./dashboard";

/**
 * Internal staff assistant. A deterministic intent router maps the question to
 * a permission-checked query function. Answers are structured facts computed
 * from the database; an LLM (if configured and within budget) may only
 * re-phrase those facts. Prompts never become SQL or shell, and the assistant
 * never takes actions — drafts and proposals are returned for a human to use.
 */

export type Fact =
  | { kind: "table"; title: string; columns: string[]; rows: { cells: string[]; href?: string }[] }
  | { kind: "stats"; title?: string; items: { label: string; value: string; hint?: string }[] }
  | { kind: "draft"; title: string; text: string }
  | { kind: "action"; label: string; href: string; note?: string };

export type AssistantAnswer = { intent: string; text: string; facts: Fact[]; tools: string[]; provider: string; inputTokens: number; outputTokens: number; costCents: number; denied?: boolean };

export type AssistantCtx = { orgId: string; userId: string; permissions: string[]; locationIds: string[] | null };

type Handler = { intent: string; perm: Permission[]; label: string; match: (q: string) => boolean; run: (db: DbOrTx, c: AssistantCtx, q: string, tz: string) => Promise<{ text: string; facts: Fact[]; tools: string[] }> };

const has = (q: string, ...words: (string | RegExp)[]) => words.some((w) => (typeof w === "string" ? q.includes(w) : w.test(q)));

function extractName(q: string) {
  const m = q.match(/(?:customer|about|to|for|reply to|respond to)\s+([a-z][a-z .'’-]{1,60})\??$/i);
  return m?.[1]?.replace(/[?.!]+$/, "").trim() ?? null;
}

async function findCustomers(db: DbOrTx, c: AssistantCtx, name: string) {
  const like = `%${name}%`;
  const list = await db
    .select()
    .from(customers)
    .where(
      and(
        eq(customers.orgId, c.orgId),
        isNull(customers.deletedAt),
        isNull(customers.mergedIntoId),
        or(sql`(${customers.firstName} || ' ' || ${customers.lastName}) ilike ${like}`, ilike(customers.companyName, like), ilike(customers.email, like), ilike(customers.lastName, like)),
      ),
    )
    .orderBy(desc(customers.createdAt))
    .limit(6);
  return list.filter((x) => !x.locationId || c.locationIds === null || c.locationIds.includes(x.locationId));
}

const filtersFor = (c: AssistantCtx, tz: string): D.DashFilters => ({ orgId: c.orgId, locationIds: c.locationIds, category: null, employeeId: null, tz });

const HANDLERS: Handler[] = [
  {
    intent: "schedule_gaps",
    label: "Find scheduling gaps",
    perm: ["calendar.view"],
    match: (q) => has(q, "gap", "open slot", "availability", "available", "free slot", "opening", "openings", "capacity"),
    run: async (db, c, q, tz) => {
      const day = has(q, "today") ? 0 : 1;
      const dateKey = addDaysToKey(zonedDateKey(new Date(), tz), day);
      const locs = (await db.select().from(locations).where(and(eq(locations.orgId, c.orgId), eq(locations.isActive, true)))).filter((l) => c.locationIds === null || c.locationIds.includes(l.id));
      const rows: { cells: string[]; href?: string }[] = [];
      let total = 0;
      for (const l of locs) {
        const { slots } = await getAvailability(db, c.orgId, { locationId: l.id, dateKey, durationMin: 120 });
        total += slots.length;
        const times = Array.from(new Set(slots.map((s) => formatInTz(s.start, l.timezone, "time"))));
        rows.push({ cells: [l.name, String(times.length), times.slice(0, 10).join(", ") + (times.length > 10 ? " …" : "") || "Fully booked or closed"], href: "/admin/calendar" });
      }
      const label = day === 0 ? "today" : `tomorrow (${dateKey})`;
      return {
        text: total ? `There are open 2-hour start times ${label} at ${rows.filter((r) => r.cells[1] !== "0").length} location(s). These respect bay, installer, working-hour, time-off and buffer rules.` : `No 2-hour openings ${label} — every location is fully booked or closed.`,
        facts: [{ kind: "table", title: `Open 2-hour start times ${label}`, columns: ["Location", "Start times", "Times"], rows }],
        tools: ["booking.getAvailability"],
      };
    },
  },
  {
    intent: "appointments_today",
    label: "Today's appointments",
    perm: ["calendar.view"],
    match: (q) => has(q, "appointment", "schedule", "scheduled", "booked", "calendar", "booking"),
    run: async (db, c, q, tz) => {
      const day = has(q, "tomorrow") ? 1 : 0;
      const key = addDaysToKey(zonedDateKey(new Date(), tz), day);
      const from = startOfZonedDay(key, tz);
      const to = startOfZonedDay(addDaysToKey(key, 1), tz);
      const list = await D.rows<{ id: string; title: string; starts_at: string | Date; status: string; location: string; tech: string | null; first_name: string | null; last_name: string | null; company_name: string | null; job_id: string | null }>(
        db,
        sql`select a.id, a.title, a.starts_at, a.status, l.name as location, u.name as tech, c.first_name, c.last_name, c.company_name, a.job_id
            from appointments a join locations l on l.id = a.location_id left join users u on u.id = a.technician_id left join customers c on c.id = a.customer_id
            where a.org_id = ${c.orgId}::uuid and a.starts_at >= ${from.toISOString()}::timestamptz and a.starts_at < ${to.toISOString()}::timestamptz and a.status not in ('cancelled','expired','hold')
              and ${D.inList("a.location_id", c.locationIds)} order by a.starts_at`,
      );
      const label = day ? "tomorrow" : "today";
      return {
        text: list.length ? `${list.length} appointment${list.length === 1 ? "" : "s"} ${label}, first at ${formatInTz(new Date(list[0].starts_at), tz, "time")}.` : `No appointments are scheduled ${label}.`,
        facts: [
          {
            kind: "table",
            title: `Appointments ${label}`,
            columns: ["Time", "Customer", "Service", "Location", "Installer", "Status"],
            rows: list.map((a) => ({ cells: [formatInTz(new Date(a.starts_at), tz, "time"), customerName({ firstName: a.first_name, lastName: a.last_name, companyName: a.company_name }), a.title, a.location, a.tech ?? "—", titleCase(a.status)], href: a.job_id ? `/admin/jobs/${a.job_id}` : "/admin/calendar" })),
          },
        ],
        tools: ["appointments.byDay"],
      };
    },
  },
  {
    intent: "estimate_followup",
    label: "Estimates needing follow-up",
    perm: ["estimates.view"],
    match: (q) => has(q, "estimate", "quote", "proposal") && !has(q, "campaign"),
    run: async (db, c, _q, tz) => {
      const list = await D.outstandingEstimates(db, filtersFor(c, tz), 15);
      const stale = list.filter((e) => e.sentAt && Date.now() - e.sentAt.getTime() > 2 * 86400_000);
      return {
        text: list.length ? `${list.length} estimate${list.length === 1 ? " is" : "s are"} awaiting a decision (${formatCents(list.reduce((s, e) => s + e.totalCents, 0))}). ${stale.length} were sent more than 2 days ago — start with the oldest.` : "No sent estimates are waiting for a customer decision.",
        facts: [
          {
            kind: "table",
            title: "Sent or viewed estimates, oldest first",
            columns: ["Estimate", "Customer", "Sent", "Viewed", "Total"],
            rows: list.map((e) => ({ cells: [e.number, customerName(e.customer), relativeTime(e.sentAt), e.viewedAt ? "Yes" : "No", formatCents(e.totalCents)], href: `/admin/estimates/${e.id}` })),
          },
        ],
        tools: ["dashboard.outstandingEstimates"],
      };
    },
  },
  {
    intent: "outstanding_balances",
    label: "Customers with balances",
    perm: ["invoices.view"],
    match: (q) => has(q, "balance", "owe", "owing", "outstanding", "overdue", "unpaid", "receivable", "invoice", "collect"),
    run: async (db, c, _q, tz) => {
      const list = await D.rows<{ id: string; first_name: string | null; last_name: string | null; company_name: string | null; n: number; bal: number; od: number; oldest: string | Date | null }>(
        db,
        sql`select c.id, c.first_name, c.last_name, c.company_name, count(*)::int as n, sum(i.total_cents - i.paid_cents - i.credited_cents)::float8 as bal,
              coalesce(sum(i.total_cents - i.paid_cents - i.credited_cents) filter (where i.due_at < now()), 0)::float8 as od, min(i.due_at) as oldest
            from invoices i join customers c on c.id = i.customer_id
            where i.org_id = ${c.orgId}::uuid and i.status in ('unpaid','sent','partially_paid','overdue') and i.total_cents - i.paid_cents - i.credited_cents > 0
              and (i.location_id is null or ${D.inList("i.location_id", c.locationIds)})
            group by c.id, c.first_name, c.last_name, c.company_name order by 6 desc limit 20`,
      );
      const total = list.reduce((s, r) => s + Number(r.bal), 0);
      const overdue = list.reduce((s, r) => s + Number(r.od), 0);
      void tz;
      return {
        text: list.length ? `${list.length} customer${list.length === 1 ? " has" : "s have"} open balances totalling ${formatCents(Math.round(total))}, of which ${formatCents(Math.round(overdue))} is past due.` : "No customers have outstanding balances.",
        facts: [
          {
            kind: "table",
            title: "Open balances by customer",
            columns: ["Customer", "Invoices", "Balance", "Past due", "Oldest due"],
            rows: list.map((r) => ({ cells: [customerName({ firstName: r.first_name, lastName: r.last_name, companyName: r.company_name }), String(r.n), formatCents(Math.round(Number(r.bal))), formatCents(Math.round(Number(r.od))), relativeTime(r.oldest)], href: `/admin/customers/${r.id}?tab=billing` })),
          },
          { kind: "action", label: "Open overdue invoices", href: "/admin/invoices?status=overdue" },
        ],
        tools: ["invoices.balancesByCustomer"],
      };
    },
  },
  {
    intent: "low_stock",
    label: "Low film stock",
    perm: ["inventory.view"],
    match: (q) => has(q, /\blow\b/, "stock", "inventory", "reorder", "running out", "film product", /\brolls?\b/),
    run: async (db, c, _q, tz) => {
      const alerts = await D.inventoryAlerts(db, filtersFor(c, tz));
      return {
        text: alerts.length ? `${alerts.length} item${alerts.length === 1 ? " is" : "s are"} at or below the reorder point${alerts.some((a) => a.kind === "film") ? `, including ${alerts.filter((a) => a.kind === "film").length} film roll item(s)` : ""}.` : "Everything is above its reorder point.",
        facts: [
          {
            kind: "table",
            title: "At or below reorder point",
            columns: ["Item", "Location", "On hand", "Reorder at", "Suggested order"],
            rows: alerts.map((a) => ({ cells: [a.name, a.location, `${a.onHand.toFixed(1)} ${a.unit}`, `${a.reorderPoint} ${a.unit}`, `${a.reorderQty} ${a.unit}`], href: "/admin/inventory" })),
          },
          ...(alerts.length ? [{ kind: "action" as const, label: "Create a purchase order", href: "/admin/purchase-orders/new", note: "Opens the PO form — nothing is ordered automatically." }] : []),
        ],
        tools: ["dashboard.inventoryAlerts", "inventory.stockSummary"],
      };
    },
  },
  {
    intent: "profitability",
    label: "Most profitable services",
    perm: ["financials.view"],
    match: (q) => has(q, "profit", "margin"),
    run: async (db, c, _q, tz) => {
      const to = new Date();
      const from = new Date(to.getTime() - 90 * 86400_000);
      const list = await D.rows<{ name: string | null; kind: string; n: number; rev: number; mat: number; lab: number }>(
        db,
        sql`select fp.name, j.kind, count(*)::int as n, coalesce(sum(${D.jobPreTax("j")}), 0)::float8 as rev, coalesce(sum(j.actual_material_cents), 0)::float8 as mat, coalesce(sum(j.labor_cost_cents), 0)::float8 as lab
            from jobs j left join film_products fp on fp.id = j.film_product_id
            where j.org_id = ${c.orgId}::uuid and j.kind <> 'warranty' and j.status in ('completed','ready_for_pickup','delivered','closed') and j.completed_at >= ${from.toISOString()}::timestamptz
              and ${D.inList("j.location_id", c.locationIds)} group by fp.name, j.kind order by (sum(${D.jobPreTax("j")}) - sum(j.actual_material_cents) - sum(j.labor_cost_cents)) desc`,
      );
      const svc = await D.topServices(db, filtersFor(c, tz), { from, to }, 5);
      const rows = list.map((r) => {
        const gp = Number(r.rev) - Number(r.mat) - Number(r.lab);
        return { cells: [`${r.name ?? "No film recorded"} (${titleCase(r.kind)})`, String(r.n), formatCents(Math.round(Number(r.rev))), formatCents(Math.round(gp)), Number(r.rev) ? `${((gp / Number(r.rev)) * 100).toFixed(1)}%` : "—", r.n ? formatCents(Math.round(gp / r.n)) : "—"] };
      });
      return {
        text: rows.length ? `Over the last 90 days, ${rows[0].cells[0]} produced the most gross profit (${rows[0].cells[3]} at ${rows[0].cells[4]} margin). Gross profit = pre-tax price − actual material − logged labor cost.` : "No completed jobs in the last 90 days to measure profitability.",
        facts: [
          { kind: "table", title: "Gross profit by film / service type — last 90 days", columns: ["Film (job type)", "Jobs", "Revenue (pre-tax)", "Gross profit", "Margin", "GP per job"], rows },
          { kind: "table", title: "Top coverage areas by accepted value — last 90 days", columns: ["Service", "Estimates", "Accepted value"], rows: svc.map((s) => ({ cells: [s.label, String(s.estimates), formatCents(s.revenueCents)] })) },
          { kind: "action", label: "Open the job profitability report", href: "/admin/reports/job-profitability?range=custom&from=" + zonedDateKey(from, tz) + "&to=" + zonedDateKey(to, tz) },
        ],
        tools: ["jobs.grossProfitByFilm", "dashboard.topServices"],
      };
    },
  },
  {
    intent: "draft_reply",
    label: "Draft a customer reply",
    perm: ["customers.view", "inbox.view"],
    match: (q) => has(q, "draft", "reply", "respond", "response", "write a message", "write back"),
    run: async (db, c, q) => {
      const name = extractName(q);
      if (!name) return { text: "Tell me who to reply to, e.g. “Draft a response to Ashley Turner”.", facts: [], tools: [] };
      const found = await findCustomers(db, c, name);
      if (!found.length) return { text: `I couldn’t find a customer matching “${name}”.`, facts: [], tools: ["customers.search"] };
      const cust = found[0];
      const [conv] = await db.select().from(conversations).where(and(eq(conversations.orgId, c.orgId), eq(conversations.customerId, cust.id))).orderBy(desc(conversations.lastMessageAt)).limit(1);
      const [inbound] = conv ? await db.select().from(messages).where(and(eq(messages.conversationId, conv.id), eq(messages.direction, "inbound"))).orderBy(desc(messages.createdAt)).limit(1) : [];
      const [openEst] = await db.select().from(estimates).where(and(eq(estimates.customerId, cust.id), sql`${estimates.status} in ('sent','viewed')`)).orderBy(desc(estimates.createdAt)).limit(1);
      const [nextJob] = await db.select().from(jobs).where(and(eq(jobs.customerId, cust.id), sql`${jobs.status} in ('scheduled','awaiting_deposit')`)).orderBy(jobs.scheduledStart).limit(1);
      const first = cust.firstName ?? "there";
      const parts = [`Hi ${first},`, "", inbound ? `Thanks for your message${inbound.body.length < 160 ? ` — “${inbound.body.trim()}”` : ""}.` : "Thanks for reaching out to us."];
      if (inbound && /saturday|open|available|time|when|book|appointment/i.test(inbound.body)) parts.push("I’m checking the schedule now and will send you a couple of open times shortly. You can also pick a time online anytime from your estimate or our booking page.");
      else if (inbound && /ceramic|carbon|film|shade|vlt|dark|percent|%/i.test(inbound.body)) parts.push("Great question. Ceramic films focus on rejecting infrared heat while carbon films give a matte look at a lower price. I’m happy to walk you through samples in person, and we’ll always confirm the shade with you before installing. (Please check your state’s tint rules for front windows.)");
      else if (inbound && /drop|night|early|leave/i.test(inbound.body)) parts.push("Let me confirm our drop-off options for your location and get right back to you.");
      else parts.push("I’ll look into this and follow up shortly.");
      if (openEst) parts.push(`Your estimate ${openEst.number} is ready whenever you are — you can compare options and approve it online.`);
      if (nextJob?.scheduledStart) parts.push(`We have you scheduled for ${nextJob.scheduledStart.toISOString().slice(0, 10)}.`);
      parts.push("", "Thanks,", "The TINT it team");
      return {
        text: `Here’s a suggested reply to ${customerName(cust)}${inbound ? " based on their latest message" : ""}. Review and edit before sending — nothing has been sent.`,
        facts: [
          ...(inbound ? [{ kind: "stats" as const, title: "Latest inbound message", items: [{ label: `${titleCase(inbound.channel)} · ${relativeTime(inbound.createdAt)}`, value: inbound.body.slice(0, 280) }] }] : []),
          { kind: "draft", title: `Draft reply to ${customerName(cust)}`, text: parts.join("\n") },
          { kind: "action", label: "Open conversation in Inbox", href: `/admin/inbox?customerId=${cust.id}` },
        ],
        tools: ["customers.search", "messages.latestInbound"],
      };
    },
  },
  {
    intent: "customer_summary",
    label: "Summarize a customer",
    perm: ["customers.view"],
    match: (q) => has(q, /summar(y|ize|ise)\s+(customer|.+)/, /tell me about/, /^customer\s+/, /who is/) && !has(q, "month", "performance", "week", "year", "today", "business", "shop"),
    run: async (db, c, q, tz) => {
      const name = extractName(q) ?? q.replace(/.*summar(y|ize|ise)\s+(of\s+)?/i, "").trim();
      if (!name || name.length < 2 || /month|performance|week|today/.test(name)) return { text: "Which customer? e.g. “Summarize customer Ashley Turner”.", facts: [], tools: [] };
      const found = await findCustomers(db, c, name);
      if (!found.length) return { text: `I couldn’t find a customer matching “${name}”.`, facts: [], tools: ["customers.search"] };
      const cust = found[0];
      const [stats] = await D.rows<{ jobs: number; done: number; paid: number; bal: number; est_open: number; last: string | Date | null }>(
        db,
        sql`select (select count(*)::int from jobs j where j.customer_id = ${cust.id}::uuid) as jobs,
              (select count(*)::int from jobs j where j.customer_id = ${cust.id}::uuid and j.status in ('completed','ready_for_pickup','delivered','closed')) as done,
              (select coalesce(sum(p.amount_cents), 0)::float8 from payments p where p.customer_id = ${cust.id}::uuid and p.status in ('succeeded','partially_refunded','disputed')) as paid,
              (select coalesce(sum(i.total_cents - i.paid_cents - i.credited_cents), 0)::float8 from invoices i where i.customer_id = ${cust.id}::uuid and i.status in ('unpaid','sent','partially_paid','overdue')) as bal,
              (select count(*)::int from estimates e where e.customer_id = ${cust.id}::uuid and e.status in ('sent','viewed')) as est_open,
              (select max(a.created_at) from activities a where a.customer_id = ${cust.id}::uuid) as last`,
      );
      const vehs = await db.select().from(vehicles).where(eq(vehicles.customerId, cust.id)).limit(5);
      const recentJobs = await db.select().from(jobs).where(eq(jobs.customerId, cust.id)).orderBy(desc(jobs.createdAt)).limit(5);
      const canMoney = hasPermission(c.permissions, "invoices.view");
      return {
        text: `${customerName(cust)} — ${titleCase(cust.type)} customer since ${formatInTz(cust.createdAt, tz, "date")}${cust.leadSource ? ` via ${titleCase(cust.leadSource)}` : ""}. ${stats?.done ?? 0} completed job(s)${canMoney ? `, ${formatCents(Math.round(Number(stats?.paid ?? 0)))} paid, ${formatCents(Math.round(Number(stats?.bal ?? 0)))} outstanding` : ""}${stats?.est_open ? `, ${stats.est_open} open estimate(s)` : ""}.${found.length > 1 ? ` (${found.length - 1} other match${found.length > 2 ? "es" : ""} — be more specific if this isn’t the right person.)` : ""}`,
        facts: [
          {
            kind: "stats",
            title: customerName(cust),
            items: [
              { label: "Contact", value: [cust.email, cust.phone].filter(Boolean).join(" · ") || "—", hint: `Prefers ${cust.preferredContact}` },
              { label: "Jobs", value: `${stats?.done ?? 0} completed of ${stats?.jobs ?? 0}` },
              ...(canMoney ? [{ label: "Lifetime paid", value: formatCents(Math.round(Number(stats?.paid ?? 0))) }, { label: "Outstanding", value: formatCents(Math.round(Number(stats?.bal ?? 0))) }] : []),
              { label: "Vehicles", value: vehs.map((v) => vehicleLabel(v)).join(", ") || "—" },
              { label: "Last activity", value: relativeTime(stats?.last ?? null) },
              { label: "Consent", value: `${cust.marketingEmailOptIn ? "Email ✓" : "Email ✗"} · ${cust.marketingSmsOptIn ? "SMS ✓" : "SMS ✗"}${cust.smsOptedOut ? " · STOP" : ""}` },
            ],
          },
          { kind: "table", title: "Recent jobs", columns: ["Job", "Title", "Status"], rows: recentJobs.map((j) => ({ cells: [j.number, j.title, titleCase(j.status)], href: `/admin/jobs/${j.id}` })) },
          { kind: "action", label: "Open customer profile", href: `/admin/customers/${cust.id}` },
        ],
        tools: ["customers.search", "customers.summary"],
      };
    },
  },
  {
    intent: "campaign_proposal",
    label: "Propose a campaign",
    perm: ["marketing.view"],
    match: (q) => has(q, "campaign", "promotion", "promo", "marketing", "newsletter", "win back", "reactivat"),
    run: async (db, c) => {
      const [r] = await D.rows<{ stale_est: number; stale_email: number; recent_done: number; recent_email: number; no_ws: number; no_ws_email: number }>(
        db,
        sql`select
              (select count(distinct e.customer_id)::int from estimates e where e.org_id = ${c.orgId}::uuid and e.status in ('sent','viewed','expired') and e.sent_at < now() - interval '5 days') as stale_est,
              (select count(distinct e.customer_id)::int from estimates e join customers cu on cu.id = e.customer_id where e.org_id = ${c.orgId}::uuid and e.status in ('sent','viewed','expired') and e.sent_at < now() - interval '5 days' and cu.marketing_email_opt_in and not cu.email_opted_out) as stale_email,
              (select count(distinct j.customer_id)::int from jobs j where j.org_id = ${c.orgId}::uuid and j.status in ('completed','delivered','closed') and j.completed_at > now() - interval '60 days') as recent_done,
              (select count(distinct j.customer_id)::int from jobs j join customers cu on cu.id = j.customer_id where j.org_id = ${c.orgId}::uuid and j.status in ('completed','delivered','closed') and j.completed_at > now() - interval '60 days' and cu.marketing_email_opt_in and not cu.email_opted_out) as recent_email,
              (select count(distinct j.customer_id)::int from jobs j where j.org_id = ${c.orgId}::uuid and j.kind = 'automotive' and j.status in ('completed','delivered','closed') and not (j.coverage ? 'windshield')) as no_ws,
              (select count(distinct j.customer_id)::int from jobs j join customers cu on cu.id = j.customer_id where j.org_id = ${c.orgId}::uuid and j.kind = 'automotive' and j.status in ('completed','delivered','closed') and not (j.coverage ? 'windshield') and cu.marketing_email_opt_in and not cu.email_opted_out) as no_ws_email`,
      );
      const n = (v: unknown) => Number(v ?? 0);
      const ideas = [
        { name: "Estimate win-back", audience: `${n(r?.stale_est)} customers with an unaccepted estimate older than 5 days`, consented: n(r?.stale_email), message: "Friendly reminder that their quote is saved, with a link to approve and book online." },
        { name: "Referral ask", audience: `${n(r?.recent_done)} customers who completed a job in the last 60 days`, consented: n(r?.recent_email), message: "Thank-you note with their referral code and an honest review request (no incentives for reviews)." },
        { name: "Windshield heat-rejection upsell", audience: `${n(r?.no_ws)} automotive customers without windshield film`, consented: n(r?.no_ws_email), message: "Explain clear windshield film for heat (where legal), with an instant-quote link." },
      ].sort((a, b) => b.consented - a.consented);
      return {
        text: `Proposal only — nothing has been created or sent. The strongest option by reachable audience is “${ideas[0].name}” (${ideas[0].consented} customers with marketing-email consent). Marketing messages go only to customers who opted in.`,
        facts: [
          { kind: "table", title: "Campaign ideas from your data", columns: ["Campaign", "Audience", "Email-consented", "Message idea"], rows: ideas.map((i) => ({ cells: [i.name, i.audience, String(i.consented), i.message] })) },
          { kind: "action", label: "Build it in Marketing", href: "/admin/marketing", note: "Campaigns require review and approval before sending." },
        ],
        tools: ["segments.estimateWinBack", "segments.recentCompleted", "segments.noWindshield"],
      };
    },
  },
  {
    intent: "month_performance",
    label: "This month's performance",
    perm: ["dashboard.view"],
    match: (q) => has(q, "month", "performance", "how are we doing", "how did we do", "summary", "summarize", "kpi", "numbers", "revenue", "sales"),
    run: async (db, c, _q, tz) => {
      const f = filtersFor(c, tz);
      const std = D.standardPeriods(tz);
      const span = std.month.to.getTime() - std.month.from.getTime();
      const prev = { from: new Date(std.month.from.getTime() - span), to: std.month.from };
      const canMoney = hasPermission(c.permissions, "payments.view") || hasPermission(c.permissions, "financials.view");
      const canFin = hasPermission(c.permissions, "financials.view");
      const [rev, revPrev, leads, conv, jobsNow, jobsPrev, out, gp] = await Promise.all([
        canMoney ? D.revenue(db, f, std.month) : null,
        canMoney ? D.revenue(db, f, prev) : null,
        D.newLeads(db, f, std.month),
        D.estimateConversion(db, f, std.month),
        D.jobCounts(db, f, std.month),
        D.jobCounts(db, f, prev),
        hasPermission(c.permissions, "invoices.view") ? D.outstandingInvoices(db, f) : null,
        canFin ? D.actualGrossProfit(db, f, std.month) : null,
      ]);
      const p = zonedParts(new Date(), tz);
      const monthName = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(p.year, p.month - 1, 15)));
      const delta = (a: number, b: number) => D.trendDelta(a, b)?.value ?? "—";
      const items = [
        ...(rev && revPrev ? [{ label: "Net revenue (cash)", value: formatCents(rev.netCents), hint: `${delta(rev.netCents, revPrev.netCents)} vs same days before` }] : []),
        { label: "Jobs completed", value: String(jobsNow.completed), hint: `${delta(jobsNow.completed, jobsPrev.completed)} vs prior period` },
        { label: "New leads", value: String(leads) },
        { label: "Estimates accepted", value: String(conv.acceptedInPeriod), hint: conv.rate === null ? undefined : `${(conv.rate * 100).toFixed(0)}% of sent converted` },
        ...(gp ? [{ label: "Gross profit", value: formatCents(gp.gpCents), hint: gp.marginBps === null ? undefined : `${(gp.marginBps / 100).toFixed(1)}% margin` }] : []),
        ...(out ? [{ label: "Outstanding A/R", value: formatCents(out.balanceCents), hint: `${out.overdueCount} overdue` }] : []),
        { label: "In production now", value: String(jobsNow.inProgress), hint: `${jobsNow.scheduled} scheduled` },
      ];
      return {
        text: `${monthName} to date: ${rev ? `${formatCents(rev.netCents)} collected (${delta(rev.netCents, revPrev!.netCents)} vs the previous ${Math.round(span / 86400_000)} days), ` : ""}${jobsNow.completed} jobs completed, ${leads} new leads and ${conv.acceptedInPeriod} estimates accepted.${out && out.overdueCount ? ` ${out.overdueCount} invoices are overdue (${formatCents(out.overdueCents)}).` : ""}`,
        facts: [{ kind: "stats", title: `${monthName} to date`, items }, { kind: "action", label: "Open the dashboard", href: "/admin?range=mtd" }],
        tools: ["dashboard.revenue", "dashboard.jobCounts", "dashboard.newLeads", "dashboard.estimateConversion", ...(gp ? ["dashboard.actualGrossProfit"] : []), ...(out ? ["dashboard.outstandingInvoices"] : [])],
      };
    },
  },
];

/** Intents that carry a customer name; checked first so names (e.g. “Owens”) can't trigger keyword intents. */
const NAME_INTENTS = ["draft_reply", "customer_summary"];

export const SUGGESTIONS = HANDLERS.map((h) => ({ intent: h.intent, label: h.label, perm: h.perm }));

function factsToText(facts: Fact[]) {
  return facts
    .map((f) => {
      if (f.kind === "table") return `${f.title}:\n${f.columns.join(" | ")}\n${f.rows.slice(0, 15).map((r) => r.cells.join(" | ")).join("\n")}`;
      if (f.kind === "stats") return `${f.title ?? ""}\n${f.items.map((i) => `${i.label}: ${i.value}${i.hint ? ` (${i.hint})` : ""}`).join("\n")}`;
      if (f.kind === "draft") return `${f.title}:\n${f.text}`;
      return "";
    })
    .filter(Boolean)
    .join("\n\n");
}

export async function monthlyUsage(db: DbOrTx, orgId: string, tz: string) {
  const p = zonedParts(new Date(), tz);
  const from = startOfZonedDay(`${p.year}-${String(p.month).padStart(2, "0")}-01`, tz);
  const [r] = await db
    .select({ cost: sql<number>`coalesce(sum(${aiLogs.costCents}), 0)::int`, n: sql<number>`count(*)::int`, llm: sql<number>`count(*) filter (where ${aiLogs.provider} <> 'rules')::int`, tokens: sql<number>`coalesce(sum(${aiLogs.inputTokens} + ${aiLogs.outputTokens}), 0)::int` })
    .from(aiLogs)
    .where(and(eq(aiLogs.orgId, orgId), eq(aiLogs.surface, "internal"), gte(aiLogs.createdAt, from)));
  return { costCents: Number(r?.cost ?? 0), questions: Number(r?.n ?? 0), llmAnswers: Number(r?.llm ?? 0), tokens: Number(r?.tokens ?? 0) };
}

/** Routes, permission-checks, answers, optionally phrases, and logs one question. */
export async function answerQuestion(db: DbOrTx, c: AssistantCtx, prompt: string, tz: string): Promise<AssistantAnswer> {
  const q = prompt.trim().toLowerCase().slice(0, 500);
  const handler = HANDLERS.find((h) => NAME_INTENTS.includes(h.intent) && h.match(q)) ?? HANDLERS.find((h) => h.match(q));
  let result: { text: string; facts: Fact[]; tools: string[] };
  let intent = handler?.intent ?? "help";
  let denied = false;
  if (!handler) {
    const allowed = HANDLERS.filter((h) => hasPermission(c.permissions, h.perm));
    result = { text: "I can answer questions about your shop data. Try one of these:", facts: [{ kind: "table", title: "Things I can do for you", columns: ["Ask about"], rows: allowed.map((h) => ({ cells: [h.label] })) }], tools: [] };
  } else if (!hasPermission(c.permissions, handler.perm)) {
    denied = true;
    intent = `${handler.intent}:denied`;
    result = { text: `Your role doesn’t have access to that (${handler.label.toLowerCase()} needs the ${handler.perm.join(" + ")} permission). Ask an owner or administrator if you need it.`, facts: [], tools: [] };
  } else {
    result = await handler.run(db, c, q, tz);
  }

  let provider = "rules";
  let inputTokens = 0;
  let outputTokens = 0;
  let costCents = 0;
  let text = result.text;
  if (!denied && handler && result.facts.length && aiProvider()) {
    const settings = await getSettings(db, c.orgId);
    const usage = await monthlyUsage(db, c.orgId, tz);
    if (usage.costCents < settings.ai.monthlyBudgetCents) {
      const facts = `${result.text}\n\n${factsToText(result.facts)}`;
      const llm = await phrase(prompt, facts, 220);
      if (llm?.text) {
        text = llm.text.trim();
        provider = llm.provider;
        inputTokens = llm.inputTokens;
        outputTokens = llm.outputTokens;
        costCents = llm.costCents;
      }
    }
  }
  await db.insert(aiLogs).values({ orgId: c.orgId, userId: c.userId, surface: "internal", prompt: prompt.slice(0, 2000), intent, tools: result.tools, response: text.slice(0, 4000), provider, inputTokens, outputTokens, costCents });
  return { intent, text, facts: result.facts, tools: result.tools, provider, inputTokens, outputTokens, costCents, denied };
}

/** A customer name from live data for the example prompt chips. */
export async function exampleCustomers(db: DbOrTx, orgId: string) {
  const [withMsg] = await db
    .select({ firstName: customers.firstName, lastName: customers.lastName, companyName: customers.companyName })
    .from(messages)
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .innerJoin(customers, eq(customers.id, conversations.customerId))
    .where(and(eq(messages.orgId, orgId), eq(messages.direction, "inbound")))
    .orderBy(desc(messages.createdAt))
    .limit(1);
  const [any] = await db.select({ firstName: customers.firstName, lastName: customers.lastName, companyName: customers.companyName }).from(customers).innerJoin(invoices, eq(invoices.customerId, customers.id)).where(eq(customers.orgId, orgId)).orderBy(desc(invoices.createdAt)).limit(1);
  return { reply: withMsg ? customerName(withMsg) : null, summary: any ? customerName(any) : null };
}
