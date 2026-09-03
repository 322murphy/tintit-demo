import { getDb } from "@/lib/db";
import { jobChecklistItems, jobPhotos, jobs } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { completeChecklistItem, completeJob, completeQc, requestQc, startJob } from "@/lib/actions/jobs";
import { recordManualPayment } from "@/lib/actions/payments";
import { formatMoney } from "@/lib/utils";
import Link from "next/link";

export default async function JobDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = await getDb();
  const [job] = await db.select().from(jobs).where(eq(jobs.id, id)).limit(1);
  if (!job) notFound();
  const checklist = await db.select().from(jobChecklistItems).where(eq(jobChecklistItems.jobId, id));
  const photos = await db.select().from(jobPhotos).where(eq(jobPhotos.jobId, id));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black">{job.number}</h1>
          <p className="text-white/60">
            {job.status} · {formatMoney(job.priceCents)} · balance {formatMoney(job.balanceCents)}
          </p>
        </div>
        {job.customerId ? (
          <Link href={`/app/customers/${job.customerId}`} className="text-sm text-[#F5C400]">
            Customer 360
          </Link>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        <form action={async () => { "use server"; await startJob(id); }}>
          <button className="rounded bg-white/10 px-3 py-2">Start job</button>
        </form>
        <form action={async () => { "use server"; await requestQc(id); }}>
          <button className="rounded bg-white/10 px-3 py-2">Request QC</button>
        </form>
        <form action={async () => { "use server"; await completeQc(id); }}>
          <button className="rounded bg-white/10 px-3 py-2">QC / Ready</button>
        </form>
        <form action={async () => { "use server"; await completeJob(id); }}>
          <button className="rounded bg-[#F5C400] px-3 py-2 font-bold text-black">Complete</button>
        </form>
        <Link href={`/app/jobs/${id}/check-in`} className="rounded bg-white/10 px-3 py-2">
          Check in
        </Link>
      </div>
      <section>
        <h2 className="font-bold">Checklist</h2>
        <ul className="mt-2 space-y-2">
          {checklist.map((item) => (
            <li key={item.id} className="flex items-center justify-between text-sm">
              <span className={item.completedAt ? "text-emerald-300" : ""}>{item.label}</span>
              {item.completedAt ? (
                <span className="text-xs text-white/40">{item.completedAt.toLocaleString()}</span>
              ) : (
                <form
                  action={async () => {
                    "use server";
                    await completeChecklistItem(id, item.key);
                  }}
                >
                  <button className="text-[#F5C400]">Done</button>
                </form>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="font-bold">Manual payment</h2>
        <form
          action={async (fd) => {
            "use server";
            await recordManualPayment({
              jobId: id,
              amountCents: Math.round(Number(fd.get("amount")) * 100),
              method: String(fd.get("method")) as "cash",
              kind: String(fd.get("kind")) as "deposit" | "balance" | "full",
            });
          }}
          className="mt-2 flex flex-wrap gap-2"
        >
          <input name="amount" type="number" step="0.01" placeholder="Amount" className="h-9 w-28 rounded border border-white/15 bg-black px-2" />
          <select name="method" className="h-9 rounded border border-white/15 bg-black">
            <option value="cash">Cash</option>
            <option value="card_terminal">Terminal</option>
            <option value="check">Check</option>
          </select>
          <select name="kind" className="h-9 rounded border border-white/15 bg-black">
            <option value="deposit">Deposit</option>
            <option value="balance">Balance</option>
            <option value="full">Full</option>
          </select>
          <button className="rounded bg-white/10 px-3">Record</button>
        </form>
      </section>
      <p className="text-xs text-white/40">{photos.length} photos on file.</p>
    </div>
  );
}
