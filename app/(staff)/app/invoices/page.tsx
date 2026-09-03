import { getDb } from "@/lib/db";
import { invoices } from "@/lib/db/schema";
import { desc } from "drizzle-orm";
import { formatMoney } from "@/lib/utils";
import Link from "next/link";

export default async function InvoicesPage() {
  const rows = await (await getDb()).select().from(invoices).orderBy(desc(invoices.createdAt));
  return (
    <div>
      <h1 className="text-2xl font-black">Invoices</h1>
      <table className="mt-4 w-full text-left text-sm">
        <thead className="text-white/50">
          <tr>
            <th className="py-2">Number</th>
            <th>Status</th>
            <th>Total</th>
            <th>Balance</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((i) => (
            <tr key={i.id} className="border-t border-white/10">
              <td className="py-2">
                <Link href={`/app/invoices/${i.id}`} className="text-[#F5C400]">
                  {i.number}
                </Link>
              </td>
              <td>{i.status}</td>
              <td>{formatMoney(i.totalCents)}</td>
              <td>{formatMoney(i.balanceCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
