"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { expenseCategories, expenses, files, jobs } from "@/lib/db/schema";
import { staffAction, canAccessLocation } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { audit } from "@/lib/services/core";
import { saveUpload } from "@/lib/services/files";
import { formatCents } from "@/lib/money";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";

const expenseSchema = z.object({
  id: zf.optUuid(),
  categoryId: zf.uuid(),
  locationId: zf.optUuid(),
  vendor: zf.optStr(120),
  description: zf.req("Description", 300),
  amount: zf.money(),
  incurredOn: zf.date(),
  paymentMethod: zf.optStr(40),
  recurrence: z.enum(["none", "monthly", "quarterly", "yearly"]),
  jobNumber: zf.optStr(30),
  receipt: z.any().optional(),
});

export async function saveExpenseAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(expenseSchema, form, async (input) => {
    const ctx = await staffAction(input.id ? "financials.update" : "financials.create");
    if (input.amount <= 0) throw badRequest("Enter an amount greater than zero.", { amount: "Amount must be positive" });
    if (!canAccessLocation(ctx, input.locationId)) throw forbidden();
    const db = await getDb();
    const [cat] = await db.select().from(expenseCategories).where(and(eq(expenseCategories.id, input.categoryId), eq(expenseCategories.orgId, ctx.orgId))).limit(1);
    if (!cat) throw badRequest("Choose a category.", { categoryId: "Choose a category" });
    let jobId: string | null = null;
    if (input.jobNumber) {
      const [j] = await db.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.orgId, ctx.orgId), eq(jobs.number, input.jobNumber.toUpperCase()))).limit(1);
      if (!j) throw badRequest(`No job ${input.jobNumber} found.`, { jobNumber: "Unknown job number" });
      jobId = j.id;
    }
    const receipt = input.receipt instanceof File && input.receipt.size > 0 ? input.receipt : null;
    const values = {
      categoryId: cat.id,
      locationId: input.locationId,
      vendor: input.vendor,
      description: input.description,
      amountCents: input.amount,
      incurredOn: input.incurredOn,
      paymentMethod: input.paymentMethod,
      recurrence: input.recurrence,
      jobId,
    };
    const id = await db.transaction(async (tx) => {
      let expenseId = input.id;
      if (expenseId) {
        const [before] = await tx.select().from(expenses).where(and(eq(expenses.id, expenseId), eq(expenses.orgId, ctx.orgId))).limit(1);
        if (!before) throw notFound("Expense");
        if (!canAccessLocation(ctx, before.locationId)) throw forbidden();
        await tx.update(expenses).set(values).where(eq(expenses.id, expenseId));
        await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: "expense.update", entityType: "expense", entityId: expenseId, summary: `Expense updated: ${input.description} (${formatCents(input.amount)})`, before, after: values });
      } else {
        const [row] = await tx.insert(expenses).values({ orgId: ctx.orgId, ...values, createdBy: ctx.userId }).returning();
        expenseId = row.id;
        await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: "expense.create", entityType: "expense", entityId: row.id, summary: `Expense recorded: ${input.description} (${formatCents(input.amount)})` });
      }
      if (receipt) {
        const f = await saveUpload(tx, { orgId: ctx.orgId, userId: ctx.userId, entityType: "expense", entityId: expenseId!, file: receipt, kind: "receipt" });
        await tx.update(expenses).set({ receiptFileId: f.id }).where(eq(expenses.id, expenseId!));
      }
      return expenseId!;
    });
    revalidatePath("/admin/expenses");
    return { message: input.id ? "Expense saved." : "Expense recorded.", data: { id } };
  });
}

export async function deleteExpenseAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("financials.delete");
    const db = await getDb();
    const [row] = await db.select().from(expenses).where(and(eq(expenses.id, id), eq(expenses.orgId, ctx.orgId))).limit(1);
    if (!row) throw notFound("Expense");
    if (!canAccessLocation(ctx, row.locationId)) throw forbidden();
    await db.transaction(async (tx) => {
      await tx.delete(expenses).where(eq(expenses.id, id));
      if (row.receiptFileId) await tx.delete(files).where(and(eq(files.id, row.receiptFileId), eq(files.orgId, ctx.orgId)));
      await audit(tx, { orgId: ctx.orgId, userId: ctx.userId, action: "expense.delete", entityType: "expense", entityId: id, summary: `Expense deleted: ${row.description} (${formatCents(row.amountCents)})`, before: row });
    });
    revalidatePath("/admin/expenses");
    return { message: "Expense deleted." };
  });
}

export async function saveCategoryAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.optUuid(), name: zf.req("Name", 80) }), form, async ({ id, name }) => {
    const ctx = await staffAction("financials.update");
    const db = await getDb();
    const all = await db.select().from(expenseCategories).where(eq(expenseCategories.orgId, ctx.orgId));
    if (all.some((c) => c.name.toLowerCase() === name.toLowerCase() && c.id !== id)) throw conflict("A category with that name already exists.");
    if (id) {
      const cur = all.find((c) => c.id === id);
      if (!cur) throw notFound("Category");
      await db.update(expenseCategories).set({ name }).where(eq(expenseCategories.id, id));
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "expense_category.rename", entityType: "expense_category", entityId: id, summary: `Renamed “${cur.name}” → “${name}”` });
    } else {
      const [row] = await db.insert(expenseCategories).values({ orgId: ctx.orgId, name }).returning();
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "expense_category.create", entityType: "expense_category", entityId: row.id, summary: `Category “${name}” added` });
    }
    revalidatePath("/admin/expenses");
    return { message: id ? "Category renamed." : "Category added." };
  });
}

export async function toggleCategoryAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("financials.update");
    const db = await getDb();
    const [cat] = await db.select().from(expenseCategories).where(and(eq(expenseCategories.id, id), eq(expenseCategories.orgId, ctx.orgId))).limit(1);
    if (!cat) throw notFound("Category");
    await db.update(expenseCategories).set({ isActive: !cat.isActive }).where(eq(expenseCategories.id, id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: cat.isActive ? "expense_category.deactivate" : "expense_category.activate", entityType: "expense_category", entityId: id, summary: `Category “${cat.name}” ${cat.isActive ? "deactivated" : "reactivated"}` });
    revalidatePath("/admin/expenses");
    return { message: cat.isActive ? "Category deactivated — existing expenses keep it." : "Category reactivated." };
  });
}
