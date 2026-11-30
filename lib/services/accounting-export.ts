import { sql } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import { accountingSync } from "@/lib/db/schema";
import { rows, type Period } from "./dashboard";
import { centsToDollarsString } from "@/lib/money";
import { customerName, toCsv } from "@/lib/utils";
import { zonedDateKey } from "@/lib/dates";

/**
 * QuickBooks-friendly CSV exports. Rows are marked in accounting_sync
 * (provider "csv_export") so the same record is not exported twice unless
 * explicitly requested. This is a file export — no data is pushed to QuickBooks.
 */

export const EXPORT_PROVIDER = "csv_export";
export type ExportEntity = "invoice" | "payment" | "expense";
export const EXPORT_ENTITIES: { key: ExportEntity; label: string; description: string }[] = [
  { key: "invoice", label: "Invoices", description: "One row per line item (QuickBooks Online invoice import layout). Issued in the period, drafts excluded; voids are included and labeled." },
  { key: "payment", label: "Payments", description: "Payments received in the period with method, reference, applied invoice, refunds and fees." },
  { key: "expense", label: "Expenses", description: "Expenses incurred in the period with vendor, category (account), method and location." },
];

const usDate = (d: Date | string, tz: string) => {
  const k = typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : zonedDateKey(new Date(d), tz);
  const [y, m, day] = k.split("-");
  return `${m}/${day}/${y}`;
};

function selectIds(entity: ExportEntity, orgId: string, p: Period, tz: string, locationIds: string[] | null) {
  const from = p.from.toISOString();
  const to = p.to.toISOString();
  const loc = (col: string) => (locationIds === null ? sql`true` : locationIds.length ? sql`(${sql.raw(col)} is null or ${sql.raw(col)} in (${sql.join(locationIds.map((id) => sql`${id}::uuid`), sql`, `)}))` : sql`false`);
  if (entity === "invoice") return sql`select i.id from invoices i where i.org_id = ${orgId}::uuid and i.status <> 'draft' and i.issued_at >= ${from}::timestamptz and i.issued_at < ${to}::timestamptz and ${loc("i.location_id")}`;
  if (entity === "payment") return sql`select py.id from payments py where py.org_id = ${orgId}::uuid and py.status in ('succeeded','partially_refunded','refunded','disputed') and py.received_at >= ${from}::timestamptz and py.received_at < ${to}::timestamptz and ${loc("py.location_id")}`;
  return sql`select x.id from expenses x where x.org_id = ${orgId}::uuid and x.incurred_on >= ${zonedDateKey(p.from, tz)}::date and x.incurred_on < ${zonedDateKey(p.to, tz)}::date and ${loc("x.location_id")}`;
}

export async function exportStatus(db: DbOrTx, orgId: string, p: Period, tz: string, locationIds: string[] | null) {
  const out: Record<ExportEntity, { total: number; exported: number; pending: number; lastExportedAt: Date | null }> = {} as never;
  for (const e of EXPORT_ENTITIES) {
    const [r] = await rows<{ total: number; exported: number; last: string | Date | null }>(
      db,
      sql`select count(*)::int as total, count(s.id)::int as exported, max(s.synced_at) as last
          from (${selectIds(e.key, orgId, p, tz, locationIds)}) t left join accounting_sync s on s.entity_id = t.id and s.provider = ${EXPORT_PROVIDER} and s.entity_type = ${e.key}`,
    );
    const total = Number(r?.total ?? 0);
    const exported = Number(r?.exported ?? 0);
    out[e.key] = { total, exported, pending: total - exported, lastExportedAt: r?.last ? new Date(r.last) : null };
  }
  return out;
}

export async function buildExport(db: DbOrTx, input: { orgId: string; entity: ExportEntity; period: Period; tz: string; locationIds: string[] | null; includeExported: boolean }) {
  const { orgId, entity, period, tz, locationIds } = input;
  const notExported = input.includeExported ? sql`true` : sql`not exists (select 1 from accounting_sync s where s.entity_id = t.id and s.provider = ${EXPORT_PROVIDER} and s.entity_type = ${entity})`;
  const idSql = sql`select t.id from (${selectIds(entity, orgId, period, tz, locationIds)}) t where ${notExported}`;

  if (entity === "invoice") {
    const list = await rows<{
      id: string;
      number: string;
      kind: string;
      status: string;
      issued_at: string | Date;
      due_at: string | Date | null;
      po_number: string | null;
      notes: string | null;
      discount_cents: number;
      tax_cents: number;
      total_cents: number;
      first_name: string | null;
      last_name: string | null;
      company_name: string | null;
      location: string | null;
      tax_rate_bps: number | null;
      description: string | null;
      quantity: number | null;
      unit_price_cents: number | null;
      line_total: number | null;
      taxable: boolean | null;
      position: number | null;
    }>(
      db,
      sql`select i.id, i.number, i.kind, i.status, i.issued_at, i.due_at, i.po_number, i.notes, i.discount_cents, i.tax_cents, i.total_cents,
            c.first_name, c.last_name, c.company_name, l.name as location, l.tax_rate_bps,
            it.description, it.quantity, it.unit_price_cents, it.total_cents as line_total, it.taxable, it.position
          from invoices i join customers c on c.id = i.customer_id left join locations l on l.id = i.location_id left join invoice_items it on it.invoice_id = i.id
          where i.id in (${idSql}) order by i.issued_at, i.number, it.position`,
    );
    const seen = new Set<string>();
    const csv = toCsv(
      list.map((r) => {
        const first = !seen.has(r.id);
        seen.add(r.id);
        return {
          InvoiceNo: r.number,
          Customer: customerName({ firstName: r.first_name, lastName: r.last_name, companyName: r.company_name }),
          InvoiceDate: usDate(r.issued_at, tz),
          DueDate: r.due_at ? usDate(r.due_at, tz) : "",
          Location: r.location ?? "",
          Memo: [r.status === "void" ? "VOID" : "", r.kind !== "standard" ? `${r.kind} invoice` : "", r.po_number ? `PO ${r.po_number}` : ""].filter(Boolean).join(" · "),
          "Item(Product/Service)": r.kind === "deposit" ? "Customer deposit" : "Window tint services",
          ItemDescription: r.description ?? "",
          ItemQuantity: r.quantity ?? "",
          ItemRate: r.unit_price_cents === null ? "" : centsToDollarsString(r.unit_price_cents),
          ItemAmount: r.line_total === null ? "" : centsToDollarsString(r.line_total),
          Taxable: r.taxable ? "Y" : "N",
          TaxRate: r.tax_rate_bps ? `${(r.tax_rate_bps / 100).toFixed(2)}%` : "",
          InvoiceDiscount: first ? centsToDollarsString(r.discount_cents) : "",
          InvoiceTax: first ? centsToDollarsString(r.tax_cents) : "",
          InvoiceTotal: first ? centsToDollarsString(r.total_cents) : "",
          Status: r.status,
        };
      }),
      ["InvoiceNo", "Customer", "InvoiceDate", "DueDate", "Location", "Memo", "Item(Product/Service)", "ItemDescription", "ItemQuantity", "ItemRate", "ItemAmount", "Taxable", "TaxRate", "InvoiceDiscount", "InvoiceTax", "InvoiceTotal", "Status"],
    );
    return { csv, ids: Array.from(seen), rowCount: list.length };
  }

  if (entity === "payment") {
    const list = await rows<{ id: string; received_at: string | Date; amount_cents: number; fee_cents: number; method: string; provider: string; provider_ref: string | null; reference: string | null; status: string; first_name: string | null; last_name: string | null; company_name: string | null; invoice_number: string | null; refunded: number; location: string | null }>(
      db,
      sql`select py.id, py.received_at, py.amount_cents, py.fee_cents, py.method, py.provider, py.provider_ref, py.reference, py.status, c.first_name, c.last_name, c.company_name, l.name as location,
            (select string_agg(i.number, ' ') from payment_allocations pa join invoices i on i.id = pa.invoice_id where pa.payment_id = py.id) as invoice_number,
            coalesce((select sum(r.amount_cents) from refunds r where r.payment_id = py.id and r.status = 'succeeded'), 0)::int as refunded
          from payments py join customers c on c.id = py.customer_id left join locations l on l.id = py.location_id where py.id in (${idSql}) order by py.received_at`,
    );
    const csv = toCsv(
      list.map((r) => ({
        Date: usDate(r.received_at, tz),
        Customer: customerName({ firstName: r.first_name, lastName: r.last_name, companyName: r.company_name }),
        PaymentMethod: r.method === "terminal" ? "Credit card (terminal)" : r.method,
        ReferenceNo: r.reference ?? r.provider_ref ?? "",
        AppliedToInvoice: r.invoice_number ?? "",
        Amount: centsToDollarsString(r.amount_cents),
        Refunded: centsToDollarsString(Number(r.refunded)),
        ProcessingFee: centsToDollarsString(r.fee_cents),
        Provider: r.provider,
        Status: r.status,
        Location: r.location ?? "",
        PaymentId: r.id,
      })),
      ["Date", "Customer", "PaymentMethod", "ReferenceNo", "AppliedToInvoice", "Amount", "Refunded", "ProcessingFee", "Provider", "Status", "Location", "PaymentId"],
    );
    return { csv, ids: list.map((r) => r.id), rowCount: list.length };
  }

  const list = await rows<{ id: string; incurred_on: string; vendor: string | null; description: string; amount_cents: number; payment_method: string | null; category: string; location: string | null; recurrence: string; job_number: string | null }>(
    db,
    sql`select x.id, to_char(x.incurred_on, 'YYYY-MM-DD') as incurred_on, x.vendor, x.description, x.amount_cents, x.payment_method, c.name as category, l.name as location, x.recurrence, j.number as job_number
        from expenses x join expense_categories c on c.id = x.category_id left join locations l on l.id = x.location_id left join jobs j on j.id = x.job_id
        where x.id in (${idSql}) order by x.incurred_on`,
  );
  const csv = toCsv(
    list.map((r) => ({
      Date: usDate(r.incurred_on, tz),
      Payee: r.vendor ?? "",
      Account: r.category,
      Memo: [r.description, r.job_number ? `Job ${r.job_number}` : "", r.recurrence !== "none" ? `Recurring ${r.recurrence}` : ""].filter(Boolean).join(" · "),
      Amount: centsToDollarsString(r.amount_cents),
      PaymentMethod: r.payment_method ?? "",
      Location: r.location ?? "",
      ExpenseId: r.id,
    })),
    ["Date", "Payee", "Account", "Memo", "Amount", "PaymentMethod", "Location", "ExpenseId"],
  );
  return { csv, ids: list.map((r) => r.id), rowCount: list.length };
}

export async function markExported(db: DbOrTx, orgId: string, entity: ExportEntity, ids: string[]) {
  const now = new Date();
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    if (!chunk.length) continue;
    await db
      .insert(accountingSync)
      .values(chunk.map((entityId) => ({ orgId, provider: EXPORT_PROVIDER, entityType: entity, entityId, status: "exported" as const, syncedAt: now })))
      .onConflictDoUpdate({ target: [accountingSync.provider, accountingSync.entityType, accountingSync.entityId], set: { syncedAt: now, status: "exported" } });
  }
}
