import { getDb } from "@/lib/db";
import { getCtx, can } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { audit, orgTimezone } from "@/lib/services/core";
import { resolvePeriod } from "@/lib/services/dashboard";
import { addDaysToKey } from "@/lib/dates";
import { centsToDollarsString } from "@/lib/money";
import { toCsv } from "@/lib/utils";
import { listExpenses } from "../query";

export async function GET(req: Request) {
  const ctx = await getCtx();
  if (!ctx || ctx.kind !== "staff" || !can(ctx, "financials.export")) return new Response("Forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const g = (k: string) => sp.get(k)?.trim() || undefined;
  const db = await getDb();
  const tz = await orgTimezone(db, ctx.orgId);
  const period = resolvePeriod(g("range") ?? "ytd", g("from"), g("to"), tz);
  const uuid = (v?: string) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined);
  const loc = g("loc");
  const list = await listExpenses(db, { orgId: ctx.orgId, locationIds: await scopedLocationIds(ctx), fromKey: period.fromKey, toKeyExclusive: addDaysToKey(period.toKey, 1), categoryId: uuid(g("category")), locationId: loc === "none" ? "none" : uuid(loc), q: g("q") });
  const csv = toCsv(
    list.map((r) => ({
      date: r.x.incurredOn,
      vendor: r.x.vendor ?? "",
      description: r.x.description,
      category: r.category,
      location: r.location ?? "Company-wide",
      amount: centsToDollarsString(r.x.amountCents),
      payment_method: r.x.paymentMethod ?? "",
      recurrence: r.x.recurrence,
      job: r.jobNumber ?? "",
      receipt: r.x.receiptFileId ? "yes" : "no",
      expense_id: r.x.id,
    })),
  );
  await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "expenses.export", entityType: "expense", summary: `Exported ${list.length} expenses (${period.fromKey} → ${period.toKey})` });
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="expenses-${period.fromKey}-to-${period.toKey}.csv"`, "Cache-Control": "no-store" } });
}
