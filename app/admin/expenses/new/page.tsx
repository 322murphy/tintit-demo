import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { expenseCategories } from "@/lib/db/schema";
import { requireStaff } from "@/lib/auth/session";
import { getLocations, orgTimezone } from "@/lib/services/core";
import { zonedDateKey } from "@/lib/dates";
import { Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { ExpenseForm } from "../expense-form";

export const metadata: Metadata = { title: "Record expense" };

export default async function NewExpensePage() {
  const ctx = await requireStaff("financials.create");
  const db = await getDb();
  const [cats, locations, tz] = await Promise.all([
    db.select().from(expenseCategories).where(and(eq(expenseCategories.orgId, ctx.orgId), eq(expenseCategories.isActive, true))).orderBy(asc(expenseCategories.name)),
    getLocations(db, ctx.orgId, { activeOnly: true, ids: ctx.locationIds }),
    orgTimezone(db, ctx.orgId),
  ]);
  return (
    <>
      <PageHeader title="Record expense" breadcrumbs={[{ label: "Expenses", href: "/admin/expenses" }, { label: "New" }]} />
      <Card className="max-w-3xl">
        <CardBody>
          <ExpenseForm categories={cats} locations={locations} today={zonedDateKey(new Date(), tz)} />
        </CardBody>
      </Card>
    </>
  );
}
