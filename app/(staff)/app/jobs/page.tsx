import { getDb } from "@/lib/db";
import { jobs } from "@/lib/db/schema";
import { desc } from "drizzle-orm";
import Link from "next/link";
import { formatMoney } from "@/lib/utils";

export default async function JobsPage() {
  const rows = await (await getDb()).select().from(jobs).orderBy(desc(jobs.updatedAt));
  return (
    <div>
      <h1 className="text-2xl font-black">Jobs</h1>
      <ul className="mt-4 divide-y divide-white/10">
        {rows.map((j) => (
          <li key={j.id} className="flex items-center justify-between py-3">
            <Link href={`/app/jobs/${j.id}`} className="font-semibold text-[#F5C400]">
              {j.number}
            </Link>
            <span className="text-sm text-white/60">{j.status}</span>
            <span className="text-sm">{formatMoney(j.priceCents)} · bal {formatMoney(j.balanceCents)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
