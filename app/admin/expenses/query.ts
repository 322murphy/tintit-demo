import "server-only";
import { and, desc, eq, gte, ilike, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import { expenseCategories, expenses, files, jobs, locations } from "@/lib/db/schema";

export type ExpenseFilters = { orgId: string; locationIds: string[] | null; fromKey: string; toKeyExclusive: string; categoryId?: string; locationId?: string; q?: string };

export function expenseWhere(f: ExpenseFilters): SQL {
  const parts: SQL[] = [eq(expenses.orgId, f.orgId), gte(expenses.incurredOn, f.fromKey), lt(expenses.incurredOn, f.toKeyExclusive)];
  if (f.locationIds) parts.push(f.locationIds.length ? or(inArray(expenses.locationId, f.locationIds), isNull(expenses.locationId))! : sql`false`);
  if (f.categoryId) parts.push(eq(expenses.categoryId, f.categoryId));
  if (f.locationId === "none") parts.push(isNull(expenses.locationId));
  else if (f.locationId) parts.push(eq(expenses.locationId, f.locationId));
  if (f.q) parts.push(or(ilike(expenses.vendor, `%${f.q}%`), ilike(expenses.description, `%${f.q}%`))!);
  return and(...parts)!;
}

export async function listExpenses(db: DbOrTx, f: ExpenseFilters, opts: { limit?: number; offset?: number } = {}) {
  const q = db
    .select({ x: expenses, category: expenseCategories.name, location: locations.name, jobNumber: jobs.number, receiptName: files.filename })
    .from(expenses)
    .innerJoin(expenseCategories, eq(expenseCategories.id, expenses.categoryId))
    .leftJoin(locations, eq(locations.id, expenses.locationId))
    .leftJoin(jobs, eq(jobs.id, expenses.jobId))
    .leftJoin(files, eq(files.id, expenses.receiptFileId))
    .where(expenseWhere(f))
    .orderBy(desc(expenses.incurredOn), desc(expenses.createdAt));
  return opts.limit ? q.limit(opts.limit).offset(opts.offset ?? 0) : q;
}

export async function expenseTotalsByCategory(db: DbOrTx, f: ExpenseFilters) {
  return db
    .select({ id: expenseCategories.id, name: expenseCategories.name, total: sql<number>`coalesce(sum(${expenses.amountCents}), 0)::float8`, n: sql<number>`count(*)::int` })
    .from(expenses)
    .innerJoin(expenseCategories, eq(expenseCategories.id, expenses.categoryId))
    .where(expenseWhere(f))
    .groupBy(expenseCategories.id, expenseCategories.name)
    .orderBy(sql`3 desc`);
}
