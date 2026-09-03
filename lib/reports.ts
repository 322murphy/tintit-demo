import { and, eq, gte, lt } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  appointments,
  automationRuns,
  invoices,
  jobs,
  leads,
  messages,
  payments,
  quotes,
  inventoryItems,
} from "@/lib/db/schema";

function startOfDay(d = new Date()) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
function startOfMonth(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

export async function dashboardMetrics() {
  const db = await getDb();
  const today = startOfDay();
  const month = startOfMonth();
  const now = new Date();

  const paid = await db.select().from(payments);
  const succeeded = paid.filter((p) => p.status === "succeeded" || p.status === "manual");
  const todayRevenue = succeeded
    .filter((p) => p.createdAt >= today)
    .reduce((s, p) => s + p.amountCents, 0);
  const monthRevenue = succeeded
    .filter((p) => p.createdAt >= month)
    .reduce((s, p) => s + p.amountCents, 0);

  const todaysAppointments = (
    await db.select().from(appointments).where(gte(appointments.startsAt, today))
  ).filter((a) => a.startsAt < new Date(today.getTime() + 86400000) && a.status !== "cancelled").length;

  const newLeads = (await db.select().from(leads).where(gte(leads.createdAt, today))).length;
  const bookings = (
    await db.select().from(appointments).where(gte(appointments.createdAt, today))
  ).filter((a) => a.status !== "cancelled").length;
  const openQuotes = (await db.select().from(quotes)).filter((q) =>
    ["draft", "started", "sent", "viewed"].includes(q.status),
  ).length;
  const quoteRows = await db.select().from(quotes);
  const accepted = quoteRows.filter((q) => q.status === "accepted").length;
  const closeRate = quoteRows.length ? Math.round((accepted / quoteRows.length) * 100) : 0;
  const avgTicket = succeeded.length
    ? Math.round(succeeded.reduce((s, p) => s + p.amountCents, 0) / succeeded.length)
    : 0;
  const outstanding = (await db.select().from(invoices))
    .filter((i) => i.status !== "paid" && i.status !== "void")
    .reduce((s, i) => s + i.balanceCents, 0);
  const jobsInProgress = (await db.select().from(jobs)).filter((j) =>
    ["checked_in", "in_progress", "qc"].includes(j.status),
  ).length;

  return {
    todayRevenue,
    monthRevenue,
    todaysAppointments,
    newLeads,
    bookings,
    openQuotes,
    closeRate,
    avgTicket,
    outstanding,
    jobsInProgress,
    now,
  };
}

export async function exceptionItems() {
  const db = await getDb();
  const items: { kind: string; title: string; href: string; detail: string }[] = [];
  const fifteenAgo = new Date(Date.now() - 15 * 60 * 1000);

  const untouched = await db
    .select()
    .from(leads)
    .where(and(eq(leads.status, "new"), lt(leads.createdAt, fifteenAgo)));
  for (const lead of untouched) {
    items.push({
      kind: "lead",
      title: `Lead untouched: ${lead.firstName} ${lead.lastName}`,
      href: `/app/customers/${lead.customerId ?? ""}`,
      detail: `Created ${lead.createdAt.toISOString()}`,
    });
  }

  const failedRuns = await db
    .select()
    .from(automationRuns)
    .where(eq(automationRuns.status, "failed"));
  for (const run of failedRuns.slice(0, 20)) {
    items.push({
      kind: "automation",
      title: `Automation failed: ${run.trigger}`,
      href: "/app/settings/automations",
      detail: run.error ?? "Unknown error",
    });
  }

  const failedMsgs = await db.select().from(messages).where(eq(messages.status, "failed"));
  for (const msg of failedMsgs.slice(0, 20)) {
    items.push({
      kind: "message",
      title: `Failed ${msg.channel}`,
      href: "/app/inbox",
      detail: msg.failureReason ?? "Send failed",
    });
  }

  const overdue = await db.select().from(invoices).where(eq(invoices.status, "overdue"));
  const unpaid = await db.select().from(invoices);
  for (const inv of unpaid.filter((i) => i.balanceCents > 0 && i.status !== "void")) {
    items.push({
      kind: "invoice",
      title: `Unpaid ${inv.number}`,
      href: `/app/invoices/${inv.id}`,
      detail: `Balance ${(inv.balanceCents / 100).toFixed(2)}`,
    });
  }
  void overdue;

  const lowStock = await db.select().from(inventoryItems);
  for (const item of lowStock.filter((i) => i.remainingFeet <= i.reorderPointFeet)) {
    items.push({
      kind: "inventory",
      title: `Low stock: ${item.manufacturer} ${item.series} ${item.shade}`,
      href: "/app/inventory",
      detail: `${item.remainingFeet} ft remaining`,
    });
  }

  const lateJobs = await db.select().from(jobs);
  const now = new Date();
  for (const job of lateJobs.filter(
    (j) => j.expectedCompletion && j.expectedCompletion < now && !["completed", "cancelled", "ready"].includes(j.status),
  )) {
    items.push({
      kind: "job",
      title: `Job running late: ${job.number}`,
      href: `/app/jobs/${job.id}`,
      detail: "Past expected completion",
    });
  }

  const noShows = await db.select().from(appointments).where(eq(appointments.status, "no_show"));
  for (const a of noShows.slice(0, 10)) {
    items.push({
      kind: "noshow",
      title: `No-show ${a.number}`,
      href: "/app/schedule",
      detail: a.startsAt.toISOString(),
    });
  }

  return items;
}

export async function leadSourcePerformance() {
  const db = await getDb();
  const rows = await db.select().from(leads);
  const map = new Map<string, { leads: number; booked: number; amount: number }>();
  for (const lead of rows) {
    const key = lead.source || "unknown";
    const cur = map.get(key) ?? { leads: 0, booked: 0, amount: 0 };
    cur.leads += 1;
    if (["booked", "checked_in", "in_progress", "ready_for_pickup", "completed"].includes(lead.status)) {
      cur.booked += 1;
    }
    cur.amount += lead.quoteAmountCents ?? 0;
    map.set(key, cur);
  }
  return [...map.entries()].map(([source, stats]) => ({ source, ...stats }));
}

export async function dailySummary() {
  const metrics = await dashboardMetrics();
  const exceptions = await exceptionItems();
  return { metrics, exceptions, generatedAt: new Date() };
}
