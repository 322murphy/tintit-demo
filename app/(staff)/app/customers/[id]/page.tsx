import { getDb } from "@/lib/db";
import {
  activityLogs,
  appointments,
  customers,
  invoices,
  jobs,
  leads,
  messages,
  notes,
  payments,
  quotes,
  reviews,
  tasks,
  vehicles,
  warranties,
} from "@/lib/db/schema";
import { desc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { addNoteAction, addVehicleAction } from "@/lib/actions/customers";
import { formatMoney, vehicleLabel } from "@/lib/utils";
import Link from "next/link";

export default async function Customer360({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = await getDb();
  const [customer] = await db.select().from(customers).where(eq(customers.id, id)).limit(1);
  if (!customer) notFound();
  const [vehicleRows, leadRows, quoteRows, apptRows, jobRows, invoiceRows, paymentRows, messageRows, noteRows, taskRows, warrantyRows, reviewRows, timeline] =
    await Promise.all([
      db.select().from(vehicles).where(eq(vehicles.customerId, id)),
      db.select().from(leads).where(eq(leads.customerId, id)),
      db.select().from(quotes).where(eq(quotes.customerId, id)),
      db.select().from(appointments).where(eq(appointments.customerId, id)),
      db.select().from(jobs).where(eq(jobs.customerId, id)),
      db.select().from(invoices).where(eq(invoices.customerId, id)),
      db.select().from(payments).where(eq(payments.customerId, id)),
      db.select().from(messages).where(eq(messages.customerId, id)),
      db.select().from(notes).where(eq(notes.customerId, id)),
      db.select().from(tasks).where(eq(tasks.customerId, id)),
      db.select().from(warranties).where(eq(warranties.customerId, id)),
      db.select().from(reviews).where(eq(reviews.customerId, id)),
      db.select().from(activityLogs).where(eq(activityLogs.customerId, id)).orderBy(desc(activityLogs.createdAt)),
    ]);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black">
            {customer.firstName} {customer.lastName}
          </h1>
          <p className="text-white/60">
            {customer.phone} · {customer.email}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          {customer.phone ? <a className="rounded bg-white/10 px-3 py-1" href={`tel:${customer.phone}`}>Call</a> : null}
          {customer.phone ? <a className="rounded bg-white/10 px-3 py-1" href={`sms:${customer.phone}`}>Text</a> : null}
          <Link className="rounded bg-[#F5C400] px-3 py-1 font-bold text-black" href={`/quote`}>
            Quote
          </Link>
        </div>
      </div>
      <section>
        <h2 className="font-bold">Vehicles</h2>
        <ul className="mt-2 text-sm">
          {vehicleRows.map((v) => (
            <li key={v.id}>{vehicleLabel(v)} {v.licensePlate} {v.vin}</li>
          ))}
        </ul>
        <form
          action={async (formData) => {
            "use server";
            await addVehicleAction(formData);
          }}
          className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-6"
        >
          <input type="hidden" name="customerId" value={id} />
          <input name="year" placeholder="Year" className="h-9 rounded border border-white/15 bg-black px-2" />
          <input name="make" placeholder="Make" className="h-9 rounded border border-white/15 bg-black px-2" />
          <input name="model" placeholder="Model" className="h-9 rounded border border-white/15 bg-black px-2" />
          <input name="vin" placeholder="VIN" className="h-9 rounded border border-white/15 bg-black px-2" />
          <input name="licensePlate" placeholder="Plate" className="h-9 rounded border border-white/15 bg-black px-2" />
          <button className="rounded bg-white/10 text-sm">Add vehicle</button>
        </form>
      </section>
      <div className="grid gap-6 md:grid-cols-2">
        <Block title="Leads" items={leadRows.map((l) => `${l.status} · ${l.source ?? ""} · ${l.quoteAmountCents ? formatMoney(l.quoteAmountCents) : ""}`)} />
        <Block title="Quotes" items={quoteRows.map((q) => `${q.number} ${q.status} ${formatMoney(q.totalCents)}`)} />
        <Block title="Appointments" items={apptRows.map((a) => `${a.number} ${a.status} ${a.startsAt.toLocaleString()}`)} />
        <Block title="Jobs" items={jobRows.map((j) => `${j.number} ${j.status}`)} />
        <Block title="Invoices" items={invoiceRows.map((i) => `${i.number} ${i.status} bal ${formatMoney(i.balanceCents)}`)} />
        <Block title="Payments" items={paymentRows.map((p) => `${p.kind} ${p.status} ${formatMoney(p.amountCents)}`)} />
        <Block title="Warranties" items={warrantyRows.map((w) => w.number)} />
        <Block title="Reviews" items={reviewRows.map((r) => `${r.rating ?? "requested"} ${r.body ?? r.skippedReason ?? ""}`)} />
        <Block title="Tasks" items={taskRows.map((t) => `${t.status} ${t.title}`)} />
        <Block title="Messages" items={messageRows.filter((m) => !m.internal).map((m) => `${m.direction} ${m.channel}: ${m.body.slice(0, 80)}`)} />
      </div>
      <section>
        <h2 className="font-bold">Internal notes</h2>
        <ul className="mt-2 space-y-1 text-sm text-white/70">
          {noteRows.map((n) => (
            <li key={n.id}>{n.body}</li>
          ))}
        </ul>
        <form action={addNoteAction} className="mt-3 flex gap-2">
          <input type="hidden" name="customerId" value={id} />
          <input name="body" required className="h-9 flex-1 rounded border border-white/15 bg-black px-2" placeholder="Internal note (never sent to customer)" />
          <button className="rounded bg-white/10 px-3 text-sm">Add</button>
        </form>
      </section>
      <section>
        <h2 className="font-bold">Timeline</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {timeline.map((a) => (
            <li key={a.id}>
              <span className="text-white/40">{a.createdAt.toLocaleString()} · </span>
              {a.summary}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Block({ title, items }: { title: string; items: string[] }) {
  return (
    <section>
      <h2 className="font-bold">{title}</h2>
      <ul className="mt-2 space-y-1 text-sm text-white/70">
        {items.length ? items.map((item) => <li key={item}>{item}</li>) : <li className="text-white/40">None</li>}
      </ul>
    </section>
  );
}
