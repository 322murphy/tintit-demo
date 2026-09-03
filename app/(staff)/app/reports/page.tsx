import { dashboardMetrics, leadSourcePerformance } from "@/lib/reports";
import { getDb } from "@/lib/db";
import { jobs, payments } from "@/lib/db/schema";
import { formatMoney } from "@/lib/utils";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const { from, to } = await searchParams;
  const fromDate = from ? new Date(from) : new Date(new Date().getFullYear(), 0, 1);
  const toDate = to ? new Date(to) : new Date();
  const metrics = await dashboardMetrics();
  const sources = await leadSourcePerformance();
  const db = await getDb();
  const pay = (await db.select().from(payments)).filter(
    (p) => (p.status === "succeeded" || p.status === "manual") && p.createdAt >= fromDate && p.createdAt <= toDate,
  );
  const jobRows = (await db.select().from(jobs)).filter((j) => j.createdAt >= fromDate && j.createdAt <= toDate);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-black">Reports</h1>
      <form className="flex gap-2 text-sm">
        <input type="date" name="from" defaultValue={fromDate.toISOString().slice(0, 10)} className="rounded bg-black px-2" />
        <input type="date" name="to" defaultValue={toDate.toISOString().slice(0, 10)} className="rounded bg-black px-2" />
        <button className="rounded bg-white/10 px-3">Filter</button>
      </form>
      <div className="grid gap-3 md:grid-cols-4">
        <Stat label="Revenue in range" value={formatMoney(pay.reduce((s, p) => s + p.amountCents, 0))} />
        <Stat label="Jobs" value={String(jobRows.length)} />
        <Stat label="Completed" value={String(jobRows.filter((j) => j.status === "completed").length)} />
        <Stat label="Month close rate" value={`${metrics.closeRate}%`} />
      </div>
      <table className="w-full text-left text-sm">
        <thead className="text-white/50">
          <tr>
            <th>Source</th>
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
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-white/10 p-4">
      <p className="text-xs text-white/50">{label}</p>
      <p className="text-xl font-bold">{value}</p>
    </div>
  );
}
