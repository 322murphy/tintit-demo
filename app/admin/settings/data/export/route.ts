import { desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { getCtx } from "@/lib/auth/session";
import { audit } from "@/lib/services/core";
import { isOwner } from "@/lib/services/settings-admin";
import { toCsv } from "@/lib/utils";
import { EXPORT_ENTITIES, type ExportEntity } from "../entities";

/** Owner-only full-table exports (CSV or JSON), org-scoped and audited. */
export async function GET(req: Request) {
  const ctx = await getCtx();
  if (!ctx || ctx.kind !== "staff" || !isOwner(ctx)) return new Response("Forbidden", { status: 403 });
  const url = new URL(req.url);
  const entity = url.searchParams.get("entity") as ExportEntity | null;
  const format = url.searchParams.get("format") === "json" ? "json" : "csv";
  if (!entity || !EXPORT_ENTITIES.some((e) => e.key === entity)) return new Response("Unknown entity", { status: 400 });
  const db = await getDb();
  const org = ctx.orgId;
  let rows: Record<string, unknown>[];
  switch (entity) {
    case "customers":
      rows = await db.select().from(t.customers).where(eq(t.customers.orgId, org)).orderBy(desc(t.customers.createdAt));
      break;
    case "leads":
      rows = await db.select().from(t.leads).where(eq(t.leads.orgId, org)).orderBy(desc(t.leads.createdAt));
      break;
    case "vehicles":
      rows = await db.select().from(t.vehicles).where(eq(t.vehicles.orgId, org)).orderBy(desc(t.vehicles.createdAt));
      break;
    case "estimates":
      rows = await db.select().from(t.estimates).where(eq(t.estimates.orgId, org)).orderBy(desc(t.estimates.createdAt));
      break;
    case "jobs":
      rows = await db.select().from(t.jobs).where(eq(t.jobs.orgId, org)).orderBy(desc(t.jobs.createdAt));
      break;
    case "appointments":
      rows = await db.select().from(t.appointments).where(eq(t.appointments.orgId, org)).orderBy(desc(t.appointments.startsAt));
      break;
    case "invoices":
      rows = await db.select().from(t.invoices).where(eq(t.invoices.orgId, org)).orderBy(desc(t.invoices.createdAt));
      break;
    case "payments":
      rows = await db.select().from(t.payments).where(eq(t.payments.orgId, org)).orderBy(desc(t.payments.receivedAt));
      break;
    case "warranties":
      rows = await db.select().from(t.warranties).where(eq(t.warranties.orgId, org)).orderBy(desc(t.warranties.createdAt));
      break;
    case "inventory":
      rows = await db.select().from(t.inventoryItems).where(eq(t.inventoryItems.orgId, org));
      break;
    case "films":
      rows = await db.select().from(t.filmProducts).where(eq(t.filmProducts.orgId, org));
      break;
    case "services":
      rows = await db.select().from(t.services).where(eq(t.services.orgId, org));
      break;
    case "consent":
      rows = await db.select().from(t.consentRecords).where(eq(t.consentRecords.orgId, org)).orderBy(desc(t.consentRecords.createdAt));
      break;
    case "audit":
      rows = await db.select().from(t.auditLogs).where(eq(t.auditLogs.orgId, org)).orderBy(desc(t.auditLogs.createdAt)).limit(5000);
      break;
    default:
      return new Response("Unknown entity", { status: 400 });
  }
  const filename = `${entity}-${new Date().toISOString().slice(0, 10)}.${format}`;
  await db.insert(t.dataJobs).values({ orgId: org, kind: "export", entity, status: "completed", filename, rowsTotal: rows.length, rowsOk: rows.length, createdBy: ctx.userId });
  await audit(db, { orgId: org, userId: ctx.userId, action: "data.export", entityType: entity, summary: `Exported ${rows.length} ${entity} rows as ${format.toUpperCase()}` });
  if (format === "json") {
    return new Response(JSON.stringify(rows, null, 2), { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store" } });
  }
  const flat = rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v !== null && typeof v === "object" ? JSON.stringify(v) : v])));
  return new Response(toCsv(flat), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store" } });
}
