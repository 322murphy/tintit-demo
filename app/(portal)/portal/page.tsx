import { requireCustomer } from "@/lib/actions/portal";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { appointments, invoices, jobs, quotes, vehicles, warranties } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { formatMoney, vehicleLabel } from "@/lib/utils";
import { acceptQuote } from "@/lib/actions/quotes";
import { createPaymentLink } from "@/lib/actions/payments";

export const dynamic = "force-dynamic";

export default async function PortalHome() {
  const user = await requireCustomer();
  if (!user?.customerId) redirect("/portal/login");
  const db = await getDb();
  const id = user.customerId;
  const [vehicleRows, quoteRows, apptRows, jobRows, invoiceRows, warrantyRows] = await Promise.all([
    db.select().from(vehicles).where(eq(vehicles.customerId, id)),
    db.select().from(quotes).where(eq(quotes.customerId, id)),
    db.select().from(appointments).where(eq(appointments.customerId, id)),
    db.select().from(jobs).where(eq(jobs.customerId, id)),
    db.select().from(invoices).where(eq(invoices.customerId, id)),
    db.select().from(warranties).where(eq(warranties.customerId, id)),
  ]);
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="text-3xl font-black">Your TINT it portal</h1>
      <section className="mt-8">
        <h2 className="font-bold">Vehicles</h2>
        <ul className="mt-2 text-sm">{vehicleRows.map((v) => <li key={v.id}>{vehicleLabel(v)}</li>)}</ul>
      </section>
      <section className="mt-8">
        <h2 className="font-bold">Quotes</h2>
        <ul className="mt-2 space-y-2">
          {quoteRows.map((q) => (
            <li key={q.id} className="rounded border border-white/10 p-3 text-sm">
              {q.number} {formatMoney(q.totalCents)} · {q.status}
              {q.status !== "accepted" ? (
                <form
                  action={async () => {
                    "use server";
                    await acceptQuote(q.id);
                  }}
                >
                  <button className="mt-2 text-[#F5C400]">Accept quote</button>
                </form>
              ) : (
                <a className="ml-2 text-[#F5C400]" href={`/booking?quoteId=${q.id}`}>
                  Book
                </a>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section className="mt-8">
        <h2 className="font-bold">Appointments</h2>
        <ul className="mt-2 text-sm">
          {apptRows.map((a) => (
            <li key={a.id}>
              {a.number} {a.startsAt.toLocaleString()} {a.status}
            </li>
          ))}
        </ul>
      </section>
      <section className="mt-8">
        <h2 className="font-bold">Jobs / photos</h2>
        <ul className="mt-2 text-sm">
          {jobRows.map((j) => (
            <li key={j.id}>
              {j.number} {j.status} balance {formatMoney(j.balanceCents)}
              {j.balanceCents > 0 ? (
                <PayButton jobId={j.id} />
              ) : null}
            </li>
          ))}
        </ul>
      </section>
      <section className="mt-8">
        <h2 className="font-bold">Invoices</h2>
        <ul className="mt-2 text-sm">
          {invoiceRows.map((i) => (
            <li key={i.id}>
              {i.number} {i.status} {formatMoney(i.totalCents)}
            </li>
          ))}
        </ul>
      </section>
      <section className="mt-8">
        <h2 className="font-bold">Warranties</h2>
        <ul className="mt-2 text-sm">
          {warrantyRows.map((w) => (
            <li key={w.id}>
              {w.number} {w.filmManufacturer} {w.filmSeries} {w.shade}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

async function PayButton({ jobId }: { jobId: string }) {
  async function pay() {
    "use server";
    const result = await createPaymentLink({ jobId, kind: "balance" });
    if (result.ok && result.url) redirect(result.url);
    throw new Error(result.ok ? "No payment URL" : result.error);
  }
  return (
    <form action={pay} className="inline">
      <button className="ml-2 text-[#F5C400]">Pay balance</button>
    </form>
  );
}
