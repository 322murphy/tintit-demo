import { getDb } from "@/lib/db";
import { getCtx, can } from "@/lib/auth/session";
import { audit, orgTimezone } from "@/lib/services/core";
import { resolvePeriod } from "@/lib/services/dashboard";
import { payrollRows } from "@/lib/services/employees";
import { centsToDollarsString } from "@/lib/money";
import { toCsv } from "@/lib/utils";

export async function GET(req: Request) {
  const ctx = await getCtx();
  if (!ctx || ctx.kind !== "staff" || !(can(ctx, "employees.export") || can(ctx, "financials.export"))) return new Response("Forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const g = (k: string) => sp.get(k)?.trim() || undefined;
  const db = await getDb();
  const tz = await orgTimezone(db, ctx.orgId);
  const period = resolvePeriod(g("range") ?? "mtd", g("from"), g("to"), tz);
  const includeCost = can(ctx, "financials.view");
  const list = await payrollRows(db, ctx.orgId, period, { includeCost });
  const csv = toCsv(
    list.map((r) => ({
      employee: r.name,
      email: r.email,
      role: r.role,
      employment_type: r.employmentType,
      hours_logged: r.hours.toFixed(2),
      ...(includeCost ? { hourly_cost: centsToDollarsString(r.hourlyCostCents ?? 0) } : {}),
      commission_approved: centsToDollarsString(r.commissionApprovedCents),
      commission_pending: centsToDollarsString(r.commissionPendingCents),
    })),
  );
  const header = `# Payroll preparation export only — no tax calculations; use compliant payroll software.\n# Period ${period.fromKey} to ${period.toKey} (${tz}). Hours = job time entries started in the period. Commissions = records for jobs completed in the period.\n`;
  await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "payroll.export", entityType: "user", summary: `Payroll prep export ${period.fromKey} → ${period.toKey} (${list.length} employees)` });
  return new Response(header + csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="payroll-prep-${period.fromKey}-to-${period.toKey}.csv"`, "Cache-Control": "no-store" } });
}
