import { getDb } from "@/lib/db";
import { quotes } from "@/lib/db/schema";
import { desc } from "drizzle-orm";
import Link from "next/link";
import { formatMoney } from "@/lib/utils";

export default async function QuotesPage() {
  const rows = await (await getDb()).select().from(quotes).orderBy(desc(quotes.createdAt));
  return (
    <div>
      <h1 className="text-2xl font-black">Quotes</h1>
      <table className="mt-4 w-full text-left text-sm">
        <thead className="text-white/50">
          <tr>
            <th className="py-2">Number</th>
            <th>Vehicle</th>
            <th>Status</th>
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((q) => (
            <tr key={q.id} className="border-t border-white/10">
              <td className="py-2">
                <Link href={`/app/quotes/${q.id}`} className="text-[#F5C400]">
                  {q.number}
                </Link>
              </td>
              <td>
                {q.year} {q.make} {q.model}
              </td>
              <td>{q.status}</td>
              <td>{formatMoney(q.totalCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
