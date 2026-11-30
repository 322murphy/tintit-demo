import "server-only";
import { sql, type SQL } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import { inList, rows, type Period } from "@/lib/services/dashboard";

export type PaymentFilters = { orgId: string; locationIds: string[] | null; period: Period; method?: string; provider?: string; status?: string; q?: string };

export const PAYMENT_METHODS = ["card", "cash", "check", "terminal", "ach", "credit", "other"];
export const PAYMENT_PROVIDERS = ["stripe", "sandbox", "manual"];
export const PAYMENT_STATUSES = ["succeeded", "partially_refunded", "refunded", "disputed", "pending", "failed"];

export type PaymentRow = {
  id: string;
  receivedAt: Date;
  amountCents: number;
  feeCents: number;
  refundedCents: number;
  method: string;
  provider: string;
  providerRef: string | null;
  reference: string | null;
  status: string;
  notes: string | null;
  customerId: string;
  customer: { firstName: string | null; lastName: string | null; companyName: string | null };
  invoiceId: string | null;
  invoiceNumber: string | null;
  location: string | null;
  recordedBy: string | null;
  openDispute: boolean;
};

function where(f: PaymentFilters): SQL {
  const parts: SQL[] = [
    sql`py.org_id = ${f.orgId}::uuid`,
    sql`py.received_at >= ${f.period.from.toISOString()}::timestamptz and py.received_at < ${f.period.to.toISOString()}::timestamptz`,
    f.locationIds === null ? sql`true` : sql`(py.location_id is null or ${inList("py.location_id", f.locationIds)})`,
  ];
  if (f.method) parts.push(sql`py.method = ${f.method}`);
  if (f.provider) parts.push(sql`py.provider = ${f.provider}`);
  if (f.status) parts.push(sql`py.status = ${f.status}`);
  if (f.q) {
    const like = `%${f.q}%`;
    parts.push(
      sql`(py.reference ilike ${like} or py.provider_ref ilike ${like} or c.first_name ilike ${like} or c.last_name ilike ${like} or c.company_name ilike ${like} or (c.first_name || ' ' || c.last_name) ilike ${like}
        or exists (select 1 from payment_allocations pa2 join invoices i2 on i2.id = pa2.invoice_id where pa2.payment_id = py.id and i2.number ilike ${like}))`,
    );
  }
  return sql.join(parts, sql` and `);
}

export async function listPayments(db: DbOrTx, f: PaymentFilters, opts: { limit?: number; offset?: number } = {}) {
  const list = await rows<{
    id: string;
    received_at: string | Date;
    amount_cents: number;
    fee_cents: number;
    refunded: number;
    method: string;
    provider: string;
    provider_ref: string | null;
    reference: string | null;
    status: string;
    notes: string | null;
    customer_id: string;
    first_name: string | null;
    last_name: string | null;
    company_name: string | null;
    invoice_id: string | null;
    invoice_number: string | null;
    location: string | null;
    recorded_by: string | null;
    open_dispute: boolean;
  }>(
    db,
    sql`select py.id, py.received_at, py.amount_cents, py.fee_cents, py.method, py.provider, py.provider_ref, py.reference, py.status, py.notes,
          coalesce((select sum(r.amount_cents) from refunds r where r.payment_id = py.id and r.status = 'succeeded'), 0)::int as refunded,
          c.id as customer_id, c.first_name, c.last_name, c.company_name,
          (select pa.invoice_id from payment_allocations pa where pa.payment_id = py.id order by pa.created_at limit 1) as invoice_id,
          (select i.number from payment_allocations pa join invoices i on i.id = pa.invoice_id where pa.payment_id = py.id order by pa.created_at limit 1) as invoice_number,
          l.name as location, u.name as recorded_by,
          exists (select 1 from chargebacks cb where cb.payment_id = py.id and cb.status = 'open') as open_dispute
        from payments py join customers c on c.id = py.customer_id left join locations l on l.id = py.location_id left join users u on u.id = py.recorded_by
        where ${where(f)} order by py.received_at desc ${opts.limit ? sql`limit ${opts.limit} offset ${opts.offset ?? 0}` : sql``}`,
  );
  return list.map(
    (r): PaymentRow => ({
      id: r.id,
      receivedAt: new Date(r.received_at),
      amountCents: Number(r.amount_cents),
      feeCents: Number(r.fee_cents),
      refundedCents: Number(r.refunded),
      method: r.method,
      provider: r.provider,
      providerRef: r.provider_ref,
      reference: r.reference,
      status: r.status,
      notes: r.notes,
      customerId: r.customer_id,
      customer: { firstName: r.first_name, lastName: r.last_name, companyName: r.company_name },
      invoiceId: r.invoice_id,
      invoiceNumber: r.invoice_number,
      location: r.location,
      recordedBy: r.recorded_by,
      openDispute: Boolean(r.open_dispute),
    }),
  );
}

export async function paymentTotals(db: DbOrTx, f: PaymentFilters) {
  const [r] = await rows<{ n: number; gross: number; fees: number; refunds: number }>(
    db,
    sql`select count(*)::int as n,
          coalesce(sum(py.amount_cents) filter (where py.status in ('succeeded','partially_refunded','refunded','disputed')), 0)::float8 as gross,
          coalesce(sum(py.fee_cents), 0)::float8 as fees,
          coalesce(sum((select coalesce(sum(r.amount_cents), 0) from refunds r where r.payment_id = py.id and r.status = 'succeeded')), 0)::float8 as refunds
        from payments py join customers c on c.id = py.customer_id where ${where(f)}`,
  );
  const gross = Math.round(Number(r?.gross ?? 0));
  const refunds = Math.round(Number(r?.refunds ?? 0));
  const fees = Math.round(Number(r?.fees ?? 0));
  return { count: Number(r?.n ?? 0), grossCents: gross, refundsCents: refunds, feesCents: fees, netCents: gross - refunds - fees };
}
