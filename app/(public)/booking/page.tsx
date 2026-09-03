import type { Metadata } from "next";
import { BookingWizard } from "@/components/booking/booking-wizard";
import { getDb, isDbConfigured } from "@/lib/db";
import { quotes } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { getCompanySettings, calcDeposit } from "@/lib/settings";

export const metadata: Metadata = { title: "Book Appointment" };

export default async function BookingPage({
  searchParams,
}: {
  searchParams: Promise<{ quoteId?: string }>;
}) {
  const { quoteId } = await searchParams;
  if (!isDbConfigured()) {
    return <div className="px-4 py-16">Database is not configured yet.</div>;
  }
  if (!quoteId) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <h1 className="text-3xl font-black">Book appointment</h1>
        <p className="mt-3 text-white/70">
          Start with an instant quote so your vehicle and package travel into the calendar automatically.
        </p>
        <a href="/quote" className="mt-6 inline-block rounded-md bg-[#F5C400] px-4 py-2 font-bold text-black">
          Get instant quote
        </a>
      </div>
    );
  }
  const [quote] = await (await getDb()).select().from(quotes).where(eq(quotes.id, quoteId)).limit(1);
  if (!quote) return <div className="px-4 py-16">Quote not found.</div>;
  const company = await getCompanySettings();
  const deposit = quote.depositCents || calcDeposit(quote.totalCents, company);
  return (
    <div className="mx-auto max-w-3xl px-4 py-16">
      <h1 className="text-4xl font-black">Book appointment</h1>
      <p className="mt-2 text-white/60">
        {quote.year} {quote.make} {quote.model} — real bay availability, no double booking.
      </p>
      <div className="mt-8">
        <BookingWizard quoteId={quote.id} quoteTotal={quote.totalCents} deposit={deposit} />
      </div>
    </div>
  );
}
