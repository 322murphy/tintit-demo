import { getDb } from "@/lib/db";
import { quoteItems, quotes } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { acceptQuote, generateQuote } from "@/lib/actions/quotes";
import { formatMoney } from "@/lib/utils";
import Link from "next/link";

export default async function QuoteDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = await getDb();
  const [quote] = await db.select().from(quotes).where(eq(quotes.id, id)).limit(1);
  if (!quote) notFound();
  const items = await db.select().from(quoteItems).where(eq(quoteItems.quoteId, id));
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-black">{quote.number}</h1>
      <p>
        {quote.year} {quote.make} {quote.model} · {quote.status}
      </p>
      <ul>
        {items.map((i) => (
          <li key={i.id} className="flex justify-between text-sm">
            <span>{i.label}</span>
            <span>{formatMoney(i.totalCents)}</span>
          </li>
        ))}
      </ul>
      <p className="text-2xl font-black text-[#F5C400]">{formatMoney(quote.totalCents)}</p>
      <div className="flex gap-2">
        <form
          action={async () => {
            "use server";
            await generateQuote(id);
          }}
        >
          <button className="rounded bg-white/10 px-3 py-2 text-sm">Mark sent</button>
        </form>
        <form
          action={async () => {
            "use server";
            await acceptQuote(id);
          }}
        >
          <button className="rounded bg-white/10 px-3 py-2 text-sm">Accept</button>
        </form>
        {quote.customerId ? (
          <Link href={`/booking?quoteId=${quote.id}`} className="rounded bg-[#F5C400] px-3 py-2 text-sm font-bold text-black">
            Book
          </Link>
        ) : null}
      </div>
    </div>
  );
}
