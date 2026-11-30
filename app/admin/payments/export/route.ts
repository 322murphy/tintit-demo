import { getDb } from "@/lib/db";
import { getCtx, can } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { audit, orgTimezone } from "@/lib/services/core";
import { resolvePeriod } from "@/lib/services/dashboard";
import { customerName, toCsv } from "@/lib/utils";
import { centsToDollarsString } from "@/lib/money";
import { listPayments } from "../query";

export async function GET(req: Request) {
  const ctx = await getCtx();
  if (!ctx || ctx.kind !== "staff" || !can(ctx, "payments.export")) return new Response("Forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const db = await getDb();
  const tz = await orgTimezone(db, ctx.orgId);
  const g = (k: string) => sp.get(k)?.trim() || undefined;
  const period = resolvePeriod(g("range") ?? "30d", g("from"), g("to"), tz);
  const list = await listPayments(db, { orgId: ctx.orgId, locationIds: await scopedLocationIds(ctx), period, method: g("method"), provider: g("provider"), status: g("status"), q: g("q") });
  const csv = toCsv(
    list.map((p) => ({
      payment_id: p.id,
      received_at: p.receivedAt.toISOString(),
      customer: customerName(p.customer),
      invoice: p.invoiceNumber ?? "",
      method: p.method,
      provider: p.provider,
      provider_ref: p.providerRef ?? "",
      reference: p.reference ?? "",
      status: p.status,
      amount: centsToDollarsString(p.amountCents),
      refunded: centsToDollarsString(p.refundedCents),
      fees: centsToDollarsString(p.feeCents),
      net: centsToDollarsString(p.amountCents - p.refundedCents - p.feeCents),
      location: p.location ?? "",
      recorded_by: p.recordedBy ?? "",
    })),
  );
  await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "payments.export", entityType: "payment", summary: `Exported ${list.length} payments (${period.fromKey} → ${period.toKey})` });
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="payments-${period.fromKey}-to-${period.toKey}.csv"`, "Cache-Control": "no-store" } });
}
