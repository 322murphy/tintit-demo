import { requireStaff } from "@/lib/actions/auth";
import { getDb } from "@/lib/db";
import { jobs } from "@/lib/db/schema";
import Link from "next/link";
import { startJob, requestQc } from "@/lib/actions/jobs";

export const dynamic = "force-dynamic";

export default async function InstallerHome() {
  const user = await requireStaff();
  const db = await getDb();
  const rows = await db.select().from(jobs);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const mine = rows.filter((j) => !["completed", "cancelled"].includes(j.status));
  const todays = mine.filter((j) => j.scheduledStart && j.scheduledStart >= today && j.scheduledStart < new Date(today.getTime() + 86400000));
  const inProgress = mine.filter((j) => j.status === "in_progress");
  const qc = mine.filter((j) => j.status === "qc");
  const nextUp = todays.find((j) => j.status === "pending" || j.status === "checked_in");

  return (
    <div className="mx-auto min-h-screen max-w-lg bg-black px-4 py-6">
      <h1 className="text-2xl font-black text-[#F5C400]">Installer</h1>
      <p className="text-sm text-white/50">
        {user.firstName} · today
      </p>
      <Section title="In progress" jobs={inProgress} />
      <Section title="Waiting for QC" jobs={qc} />
      <Section title="Today" jobs={todays} />
      {nextUp ? (
        <form
          action={async () => {
            "use server";
            await startJob(nextUp.id);
          }}
          className="mt-4"
        >
          <button className="w-full rounded-md bg-[#F5C400] py-3 font-bold text-black">Start next job {nextUp.number}</button>
        </form>
      ) : null}
    </div>
  );
}

function Section({
  title,
  jobs: jobRows,
}: {
  title: string;
  jobs: typeof jobs.$inferSelect[];
}) {
  return (
    <section className="mt-6">
      <h2 className="text-sm font-bold uppercase tracking-wide text-white/50">{title}</h2>
      <ul className="mt-2 space-y-2">
        {jobRows.map((j) => (
          <li key={j.id} className="rounded-xl border border-white/10 p-4">
            <Link href={`/app/jobs/${j.id}`} className="font-bold">
              {j.number}
            </Link>
            <p className="text-sm text-white/60">
              {j.filmSeries} {j.shade} · {j.coverage}
            </p>
            <p className="text-sm">{j.status}</p>
            {j.status === "in_progress" ? (
              <form
                action={async () => {
                  "use server";
                  await requestQc(j.id);
                }}
              >
                <button className="mt-2 text-sm text-[#F5C400]">Request QC</button>
              </form>
            ) : null}
          </li>
        ))}
        {!jobRows.length ? <li className="text-sm text-white/40">None</li> : null}
      </ul>
    </section>
  );
}
