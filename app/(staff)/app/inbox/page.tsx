import { getDb } from "@/lib/db";
import { conversations, customers, messages } from "@/lib/db/schema";
import { desc, eq } from "drizzle-orm";
import { sendCustomerMessage } from "@/lib/actions/messages";

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const { id } = await searchParams;
  const db = await getDb();
  const convos = await db.select().from(conversations).orderBy(desc(conversations.lastMessageAt));
  const active = id ? convos.find((c) => c.id === id) ?? convos[0] : convos[0];
  const thread = active
    ? await db.select().from(messages).where(eq(messages.conversationId, active.id))
    : [];
  const customer = active?.customerId
    ? (await db.select().from(customers).where(eq(customers.id, active.customerId)).limit(1))[0]
    : null;

  return (
    <div className="grid gap-4 md:grid-cols-[240px_1fr_240px]">
      <aside className="space-y-2">
        <h1 className="text-xl font-black">Inbox</h1>
        {convos.map((c) => (
          <a key={c.id} href={`/app/inbox?id=${c.id}`} className="block rounded border border-white/10 p-2 text-sm">
            {c.channel} · {c.lastMessageAt.toLocaleString()}
          </a>
        ))}
      </aside>
      <section>
        <div className="space-y-3">
          {thread.map((m) => (
            <div
              key={m.id}
              className={`rounded-lg p-3 text-sm ${m.internal ? "border border-dashed border-amber-400/40 text-amber-200" : m.direction === "outbound" ? "bg-white/5" : "bg-[#F5C400]/10"}`}
            >
              <p className="text-xs text-white/40">
                {m.direction} {m.channel} {m.status} {m.internal ? "(internal — not sent)" : ""}
              </p>
              <p>{m.body}</p>
            </div>
          ))}
        </div>
        {customer ? (
          <form
            action={async (fd) => {
              "use server";
              await sendCustomerMessage({
                customerId: customer.id,
                channel: String(fd.get("channel")) as "sms" | "email",
                to: String(fd.get("channel")) === "email" ? customer.email ?? "" : customer.phone ?? "",
                body: String(fd.get("body")),
                internal: fd.get("internal") === "on",
              });
            }}
            className="mt-4 space-y-2"
          >
            <textarea name="body" required className="min-h-20 w-full rounded border border-white/15 bg-black p-2" />
            <div className="flex items-center gap-2 text-sm">
              <select name="channel" className="rounded bg-black">
                <option value="sms">SMS</option>
                <option value="email">Email</option>
              </select>
              <label className="flex items-center gap-1">
                <input type="checkbox" name="internal" /> Internal note
              </label>
              <button className="rounded bg-[#F5C400] px-3 py-1 font-bold text-black">Send</button>
            </div>
          </form>
        ) : null}
      </section>
      <aside className="text-sm">
        {customer ? (
          <div>
            <p className="font-bold">
              {customer.firstName} {customer.lastName}
            </p>
            <p>{customer.phone}</p>
            <p>{customer.email}</p>
            <a className="text-[#F5C400]" href={`/app/customers/${customer.id}`}>
              Open profile
            </a>
          </div>
        ) : (
          <p className="text-white/50">Select a conversation</p>
        )}
      </aside>
    </div>
  );
}
