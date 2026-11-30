import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { Copy, Download, Plus, Upload } from "lucide-react";
import { getDb } from "@/lib/db";
import { customers, invoices, savedViews, users } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { FilterBar, FilterSelect, PageHeader, Pagination, pageParam, strParam, withParams } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { customerName, formatPhone, titleCase, cn } from "@/lib/utils";
import { formatCents } from "@/lib/money";
import { relativeTime } from "@/lib/dates";
import { CUSTOMER_TYPES, LEAD_SOURCES } from "@/lib/catalog/labels";
import { CustomerTable } from "./customer-table";
import { SavedViews } from "./saved-views";

export const metadata: Metadata = { title: "Customers" };
const PAGE_SIZE = 25;

export default async function CustomersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("customers.view");
  const params = await searchParams;
  const db = await getDb();
  const page = pageParam(params.page);
  const q = strParam(params.q);
  const type = strParam(params.type);
  const tag = strParam(params.tag);
  const rep = strParam(params.rep);
  const source = strParam(params.source);
  const locs = await scopedLocationIds(ctx);

  const base: SQL[] = [eq(customers.orgId, ctx.orgId), isNull(customers.deletedAt)];
  if (locs) base.push(or(inArray(customers.locationId, locs), isNull(customers.locationId))!);
  const where = [...base];
  if (type) where.push(eq(customers.type, type as never));
  if (tag) where.push(sql`${customers.tags} ? ${tag}`);
  if (source) where.push(eq(customers.leadSource, source));
  if (rep === "none") where.push(isNull(customers.assignedTo));
  else if (rep && /^[0-9a-f-]{36}$/i.test(rep)) where.push(eq(customers.assignedTo, rep));
  if (q) {
    const like = `%${q}%`;
    const digits = q.replace(/\D/g, "");
    where.push(
      or(
        ilike(customers.firstName, like),
        ilike(customers.lastName, like),
        ilike(customers.companyName, like),
        ilike(customers.email, like),
        ilike(customers.phone, like),
        digits.length >= 3 ? ilike(customers.phoneNormalized, `%${digits}%`) : undefined,
        sql`(coalesce(${customers.firstName}, '') || ' ' || coalesce(${customers.lastName}, '')) ilike ${like}`,
      )!,
    );
  }
  const cond = and(...where);
  const [[{ total }], rows, tagRows, views, staff] = await Promise.all([
    db.select({ total: sql<number>`count(*)::int` }).from(customers).where(cond),
    db
      .select({
        c: customers,
        assignee: users.name,
        balance: sql<number>`coalesce((select sum(${invoices.totalCents} - ${invoices.paidCents} - ${invoices.creditedCents}) from ${invoices} where ${invoices.customerId} = ${customers.id} and ${invoices.status} in ('unpaid','sent','partially_paid','overdue')), 0)::int`,
        lifetime: sql<number>`coalesce((select sum(${invoices.paidCents}) from ${invoices} where ${invoices.customerId} = ${customers.id} and ${invoices.kind} <> 'deposit'), 0)::int`,
      })
      .from(customers)
      .leftJoin(users, eq(users.id, customers.assignedTo))
      .where(cond)
      .orderBy(desc(customers.createdAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db.select({ tag: sql<string>`jsonb_array_elements_text(${customers.tags})` }).from(customers).where(and(...base)),
    db.select().from(savedViews).where(and(eq(savedViews.orgId, ctx.orgId), eq(savedViews.userId, ctx.userId), eq(savedViews.module, "customers"))).orderBy(savedViews.createdAt),
    db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.orgId, ctx.orgId), eq(users.kind, "staff"), eq(users.isActive, true))).orderBy(users.name),
  ]);

  const tagCounts = new Map<string, number>();
  for (const r of tagRows) tagCounts.set(r.tag, (tagCounts.get(r.tag) ?? 0) + 1);
  const topTags = Array.from(tagCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 14);

  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (typeof v === "string" && v && k !== "page") sp.set(k, v);
  const currentQuery = sp.toString();
  const canBulk = can(ctx, "customers.update");

  return (
    <>
      <PageHeader
        title="Customers"
        description="Every person and business you work with — vehicles, properties, estimates, jobs and balances in one place."
        actions={
          <>
            {can(ctx, ["customers.update", "customers.delete"]) ? (
              <LinkButton href="/admin/customers/duplicates" size="sm" variant="outline">
                <Copy className="size-4" aria-hidden /> Duplicates
              </LinkButton>
            ) : null}
            {can(ctx, "customers.create") ? (
              <LinkButton href="/admin/customers/import" size="sm" variant="outline">
                <Upload className="size-4" aria-hidden /> Import
              </LinkButton>
            ) : null}
            {can(ctx, "customers.export") ? (
              <a className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 text-sm font-medium hover:bg-surface-2" href={withParams("/admin/customers/export", {}, params)}>
                <Download className="size-4" aria-hidden /> Export CSV
              </a>
            ) : null}
            {can(ctx, "customers.create") ? (
              <LinkButton href="/admin/customers/new" size="sm">
                <Plus className="size-4" aria-hidden /> New customer
              </LinkButton>
            ) : null}
          </>
        }
      />
      <SavedViews views={views.map((v) => ({ id: v.id, name: v.name, query: v.query }))} currentQuery={currentQuery} />
      <FilterBar path="/admin/customers" params={params} searchPlaceholder="Name, email, phone, company…">
        {tag ? <input type="hidden" name="tag" value={tag} /> : null}
        <FilterSelect name="type" label="Type" value={type} options={CUSTOMER_TYPES} />
        <FilterSelect name="source" label="Source" value={source} options={LEAD_SOURCES.concat([{ value: "import", label: "CSV import" }])} />
        <FilterSelect name="rep" label="Rep" value={rep} options={[{ value: "none", label: "Unassigned" }, ...staff.map((s) => ({ value: s.id, label: s.name }))]} />
      </FilterBar>
      {topTags.length ? (
        <div className="-mt-1 mb-4 flex flex-wrap items-center gap-1.5" aria-label="Filter by tag">
          <span className="mr-1 text-xs font-medium uppercase tracking-wide text-faint">Tags</span>
          {topTags.map(([t, n]) => (
            <Link
              key={t}
              href={withParams("/admin/customers", { tag: tag === t ? null : t, page: null }, params)}
              aria-current={tag === t ? "true" : undefined}
              className={cn("rounded-full border px-2.5 py-0.5 text-xs", tag === t ? "border-brand bg-brand/15 font-semibold text-fg" : "border-border bg-surface text-muted hover:text-fg")}
            >
              {t} <span className="text-faint">{n}</span>
            </Link>
          ))}
          {tag && !tagCounts.has(tag) ? <span className="rounded-full border border-brand bg-brand/15 px-2.5 py-0.5 text-xs font-semibold">{tag}</span> : null}
        </div>
      ) : null}
      <CustomerTable
        canBulk={canBulk}
        staff={staff}
        emptyTitle={q || type || tag || rep || source ? "No customers match these filters" : "No customers yet"}
        rows={rows.map((r) => ({
          id: r.c.id,
          name: customerName(r.c),
          type: titleCase(r.c.type),
          email: r.c.email,
          phone: formatPhone(r.c.phone),
          source: r.c.leadSource ? titleCase(r.c.leadSource) : "—",
          tags: r.c.tags,
          ltv: formatCents(r.lifetime),
          balance: r.balance > 0 ? formatCents(r.balance) : null,
          added: relativeTime(r.c.createdAt),
          assignee: r.assignee,
        }))}
      />
      <Pagination path="/admin/customers" page={page} pageSize={PAGE_SIZE} total={total} params={params} />
    </>
  );
}
