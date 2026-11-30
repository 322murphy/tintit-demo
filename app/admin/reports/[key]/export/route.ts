import { getDb } from "@/lib/db";
import { getCtx, can } from "@/lib/auth/session";
import { audit } from "@/lib/services/core";
import { csvValue, getReport } from "@/lib/services/reports";
import { resolveFilters } from "@/components/dashboard/filters";
import { toCsv } from "@/lib/utils";

export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const ctx = await getCtx();
  if (!ctx || ctx.kind !== "staff" || !can(ctx, "reports.export")) return new Response("Forbidden", { status: 403 });
  const { key } = await params;
  const def = getReport(key);
  if (!def) return new Response("Not found", { status: 404 });
  if (!can(ctx, def.perm)) return new Response("Forbidden", { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams.entries());
  const db = await getDb();
  const { filters, period, locationLabel } = await resolveFilters(db, ctx, sp);
  const result = await def.run(db, filters, period);
  const cols = result.columns.map((c) => c.label);
  const body = result.rows.map((r) => Object.fromEntries(result.columns.map((c) => [c.label, csvValue(r[c.key] ?? null, c.format)])));
  if (result.totals) body.push(Object.fromEntries(result.columns.map((c) => [c.label, csvValue(result.totals![c.key] ?? null, c.format)])));
  const header = `# ${def.title} — ${result.snapshot ? "snapshot" : `${period.fromKey} to ${period.toKey}`} — ${locationLabel}\n# Operational reporting — not audited financial statements. Money in dollars; minutes columns in hours.\n`;
  await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "reports.export", entityType: "report", entityId: def.key, summary: `Exported report “${def.title}” (${result.rows.length} rows)` });
  return new Response(header + toCsv(body, cols), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${def.key}-${period.fromKey}-to-${period.toKey}.csv"`, "Cache-Control": "no-store" },
  });
}
