import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { and, asc, eq, or } from "drizzle-orm";
import { Paperclip } from "lucide-react";
import { getDb } from "@/lib/db";
import { auditLogs, expenseCategories, expenses, files, jobs, users } from "@/lib/db/schema";
import { requireStaff, can, canAccessLocation } from "@/lib/auth/session";
import { getLocations, orgTimezone } from "@/lib/services/core";
import { zonedDateKey, formatInTz } from "@/lib/dates";
import { Card, CardBody, CardHeader, PageHeader } from "@/components/ui/primitives";
import { formatCents } from "@/lib/money";
import { DeleteExpense, ExpenseForm } from "../expense-form";

export const metadata: Metadata = { title: "Expense" };

export default async function ExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff("financials.update");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const db = await getDb();
  const [row] = await db
    .select({ x: expenses, jobNumber: jobs.number, receiptName: files.filename })
    .from(expenses)
    .leftJoin(jobs, eq(jobs.id, expenses.jobId))
    .leftJoin(files, eq(files.id, expenses.receiptFileId))
    .where(and(eq(expenses.id, id), eq(expenses.orgId, ctx.orgId)))
    .limit(1);
  if (!row || !canAccessLocation(ctx, row.x.locationId)) notFound();
  const [cats, locations, tz, history, creator] = await Promise.all([
    db.select().from(expenseCategories).where(and(eq(expenseCategories.orgId, ctx.orgId), or(eq(expenseCategories.isActive, true), eq(expenseCategories.id, row.x.categoryId)))).orderBy(asc(expenseCategories.name)),
    getLocations(db, ctx.orgId, { activeOnly: true, ids: ctx.locationIds }),
    orgTimezone(db, ctx.orgId),
    db.select({ a: auditLogs, by: users.name }).from(auditLogs).leftJoin(users, eq(users.id, auditLogs.userId)).where(and(eq(auditLogs.orgId, ctx.orgId), eq(auditLogs.entityType, "expense"), eq(auditLogs.entityId, id))).orderBy(asc(auditLogs.createdAt)),
    row.x.createdBy ? db.select({ name: users.name }).from(users).where(eq(users.id, row.x.createdBy)).limit(1) : Promise.resolve([]),
  ]);
  const x = row.x;
  return (
    <>
      <PageHeader
        title={`${x.vendor ?? "Expense"} · ${formatCents(x.amountCents)}`}
        description={`${x.description} · ${x.incurredOn}${creator[0] ? ` · recorded by ${creator[0].name}` : x.isSample ? " · sample data" : ""}`}
        breadcrumbs={[{ label: "Expenses", href: "/admin/expenses" }, { label: x.description }]}
        actions={
          <>
            {x.receiptFileId ? (
              <a href={`/api/files/${x.receiptFileId}`} target="_blank" rel="noopener" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 text-sm font-semibold hover:bg-surface-2">
                <Paperclip className="size-4" aria-hidden /> Receipt
              </a>
            ) : null}
            {can(ctx, "financials.delete") ? <DeleteExpense id={x.id} /> : null}
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardBody>
            <ExpenseForm
              expense={{ id: x.id, categoryId: x.categoryId, locationId: x.locationId, vendor: x.vendor, description: x.description, amountCents: x.amountCents, incurredOn: x.incurredOn, paymentMethod: x.paymentMethod, recurrence: x.recurrence, jobNumber: row.jobNumber, receiptName: row.receiptName }}
              categories={cats}
              locations={locations}
              today={zonedDateKey(new Date(), tz)}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Change history" />
          <CardBody>
            {history.length ? (
              <ol className="space-y-3 text-sm">
                {history.map(({ a, by }) => (
                  <li key={a.id}>
                    <p>{a.summary}</p>
                    <p className="text-xs text-faint">
                      {formatInTz(a.createdAt, tz)} · {by ?? "System"}
                    </p>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-muted">No changes recorded since import.</p>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}
