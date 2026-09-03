import { dashboardMetrics, exceptionItems, leadSourcePerformance } from "@/lib/reports";
import { getDb } from "@/lib/db";
import { activityLogs, appointments, leads, pipelineStages } from "@/lib/db/schema";
import { desc } from "drizzle-orm";
import { formatMoney } from "@/lib/utils";
import Link from "next/link";
import { requireStaff } from "@/lib/actions/auth";

export default async function DashboardPage() {
  await requireStaff();
  const metrics = await dashboardMetrics();
  const exceptions = await exceptionItems();
  const sources = await leadSourcePerformance();
  const db = await getDb();
  const activity = await db.select().from(activityLogs).orderBy(desc(activityLogs.createdAt)).limit(12);
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const appts = await db.select().from(appointments);
  const todayAppts = appts.filter((a) => a.startsAt >= todayStart && a.startsAt < new Date(todayStart.getTime() + 86400000));
  const stages = await db.select().from(pipelineStages);
  const allLeads = await db.select().from(leads);

  const cards = [
    ["Today revenue", formatMoney(metrics.todayRevenue)],
    ["Month revenue", formatMoney(metrics.monthRevenue)],
    ["Today appointments", String(metrics.todaysAppointments)],
    ["New leads", String(metrics.newLeads)],
    ["Bookings", String(metrics.bookings)],
    ["Open quotes", String(metrics.openQuotes)],
    ["Close rate", `${metrics.closeRate}%`],
    ["Avg ticket", formatMoney(metrics.avgTicket)],
    ["Outstanding", formatMoney(metrics.outstanding)],
    ["Jobs in progress", String(metrics.jobsInProgress)],
  ];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-black">Owner dashboard</h1>
        <p className="text-sm text-white/50">Live numbers from payments, leads, jobs, and invoices.</p>
      </div>
      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-red-300">Needs attention</h2>
        {exceptions.length ? (
          <ul className="space-y-2">
            {exceptions.slice(0, 12).map((item, i) => (
              <li key={`${item.kind}-${i}`}>
                <Link href={item.href} className="block rounded-md border border-red-500/20 bg-red-500/5 p-3">
                  <p className="font-medium">{item.title}</p>
                  <p className="text-sm text-white/50">{item.detail}</p>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-white/50">No exceptions right now.</p>
        )}
      </section>
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {cards.map(([label, value]) => (
          <div key={label} className="rounded-xl border border-white/10 p-4">
            <p className="text-xs text-white/50">{label}</p>
            <p className="mt-1 text-xl font-bold">{value}</p>
          </div>
        ))}
      </section>
      <section className="grid gap-6 lg:grid-cols-2">
        <div>
          <h2 className="font-bold">Today&apos;s schedule</h2>
          <ul className="mt-3 space-y-2">
            {todayAppts.map((a) => (
              <li key={a.id} className="rounded-md border border-white/10 p-3 text-sm">
                {a.startsAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} · {a.number} · {a.status}
              </li>
            ))}
            {!todayAppts.length ? <li className="text-white/50">No appointments today.</li> : null}
          </ul>
        </div>
        <div>
          <h2 className="font-bold">Pipeline</h2>
          <ul className="mt-3 space-y-1 text-sm">
            {stages.map((s) => (
              <li key={s.id} className="flex justify-between">
                <span>{s.name}</span>
                <span>{allLeads.filter((l) => l.pipelineStageId === s.id).length}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>
      <section>
        <h2 className="font-bold">Lead sources</h2>
        <table className="mt-3 w-full text-left text-sm">
          <thead className="text-white/50">
            <tr>
              <th className="py-1">Source</th>
              <th>Leads</th>
              <th>Booked</th>
            </tr>
          </thead>
          <tbody>
            {sources.map((s) => (
              <tr key={s.source} className="border-t border-white/10">
                <td className="py-1">{s.source}</td>
                <td>{s.leads}</td>
                <td>{s.booked}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section>
        <h2 className="font-bold">Recent activity</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {activity.map((a) => (
            <li key={a.id} className="border-b border-white/5 pb-2">
              <span className="text-white/40">{a.createdAt.toLocaleString()} · </span>
              {a.summary}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
