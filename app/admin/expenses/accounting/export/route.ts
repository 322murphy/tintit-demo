import { getDb } from "@/lib/db";
import { getCtx, can } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { audit, orgTimezone } from "@/lib/services/core";
import { resolvePeriod } from "@/lib/services/dashboard";
import { buildExport, markExported, type ExportEntity } from "@/lib/services/accounting-export";

/** POST so that marking rows as exported never happens from a link prefetch or crawler. */
export async function POST(req: Request) {
  const ctx = await getCtx();
  if (!ctx || ctx.kind !== "staff" || !can(ctx, "financials.export")) return new Response("Forbidden", { status: 403 });
  const form = await req.formData();
  const entity = String(form.get("entity") ?? "") as ExportEntity;
  if (!["invoice", "payment", "expense"].includes(entity)) return new Response("Unknown export", { status: 400 });
  const db = await getDb();
  const tz = await orgTimezone(db, ctx.orgId);
  const s = (k: string) => (form.get(k) ? String(form.get(k)) : undefined);
  const period = resolvePeriod(s("range"), s("from"), s("to"), tz);
  const includeExported = form.get("include") === "1";
  const result = await db.transaction(async (tx) => {
    const out = await buildExport(tx, { orgId: ctx.orgId, entity, period, tz, locationIds: await scopedLocationIds(ctx), includeExported });
    await markExported(tx, ctx.orgId, entity, out.ids);
    await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: `accounting.export.${entity}`, entityType: entity, summary: `CSV export: ${out.ids.length} ${entity}${out.ids.length === 1 ? "" : "s"} (${period.fromKey} → ${period.toKey})${includeExported ? ", incl. previously exported" : ""}` });
    return out;
  });
  return new Response(result.csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="quickbooks-${entity}s-${period.fromKey}-to-${period.toKey}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
