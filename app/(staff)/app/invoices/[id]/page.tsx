import { getDb } from "@/lib/db";
import { invoiceItems, invoices } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { formatMoney } from "@/lib/utils";
import { PrintButton } from "@/components/staff/print-button";
import { getCompanySettings } from "@/lib/settings";

export default async function InvoiceDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = await getDb();
  const [invoice] = await db.select().from(invoices).where(eq(invoices.id, id)).limit(1);
  if (!invoice) notFound();
  const items = await db.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, id));
  const company = await getCompanySettings();
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex justify-between">
        <div>
          <p className="text-sm text-white/50">{company.name}</p>
          <h1 className="text-2xl font-black">{invoice.number}</h1>
        </div>
        <p className="text-sm">{invoice.status}</p>
      </div>
      <ul>
        {items.map((item) => (
          <li key={item.id} className="flex justify-between text-sm">
            <span>{item.label}</span>
            <span>{formatMoney(item.totalCents)}</span>
          </li>
        ))}
      </ul>
      <p>Total {formatMoney(invoice.totalCents)}</p>
      <p>Paid {formatMoney(invoice.amountPaidCents)}</p>
      <p className="text-xl font-bold">Balance {formatMoney(invoice.balanceCents)}</p>
      <PrintButton />
    </div>
  );
}
