import { getDb } from "@/lib/db";
import { tasks } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export default async function TasksPage() {
  const db = await getDb();
  const rows = await db.select().from(tasks);
  const overdue = rows.filter((t) => t.status === "open" && t.dueAt && t.dueAt < new Date());
  async function complete(formData: FormData) {
    "use server";
    await (await getDb())
      .update(tasks)
      .set({ status: "done", completedAt: new Date(), updatedAt: new Date() })
      .where(eq(tasks.id, String(formData.get("id"))));
  }
  return (
    <div>
      <h1 className="text-2xl font-black">Tasks</h1>
      {overdue.length ? <p className="mt-2 text-red-300">{overdue.length} overdue</p> : null}
      <ul className="mt-4 space-y-2">
        {rows.map((t) => (
          <li key={t.id} className="flex items-center justify-between rounded border border-white/10 p-3 text-sm">
            <div>
              <p className="font-semibold">{t.title}</p>
              <p className="text-white/50">
                {t.status} {t.dueAt ? `· due ${t.dueAt.toLocaleString()}` : ""} {t.priority}
              </p>
            </div>
            {t.status !== "done" ? (
              <form action={complete}>
                <input type="hidden" name="id" value={t.id} />
                <button className="text-[#F5C400]">Complete</button>
              </form>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
