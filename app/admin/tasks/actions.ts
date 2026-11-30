"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { tasks } from "@/lib/db/schema";
import { staffAction, canAccessLocation } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { audit, orgTimezone } from "@/lib/services/core";
import { addComment, createTask, searchRelated, setTaskStatus, updateTask } from "@/lib/services/tasks";
import { zonedToUtc } from "@/lib/dates";
import { forbidden, notFound } from "@/lib/errors";

const priority = z.enum(["low", "normal", "high", "urgent"]);
const recurrence = z.enum(["none", "daily", "weekly", "monthly"]);

async function dueFrom(orgId: string, date: string | null, time: string | null) {
  if (!date) return null;
  const db = await getDb();
  const tz = await orgTimezone(db, orgId);
  return zonedToUtc(date, time && /^\d{2}:\d{2}$/.test(time) ? time : "17:00", tz);
}

async function loadTask(orgId: string, id: string, ctx: Awaited<ReturnType<typeof staffAction>>) {
  const db = await getDb();
  const [t] = await db.select().from(tasks).where(and(eq(tasks.id, id), eq(tasks.orgId, orgId))).limit(1);
  if (!t) throw notFound("Task");
  if (!canAccessLocation(ctx, t.locationId)) throw forbidden();
  return t;
}

export async function createTaskAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({
      title: zf.req("Title", 200),
      description: zf.optStr(4000),
      priority,
      dueDate: zf.optDate(),
      dueTime: zf.optStr(5),
      assignedTo: zf.optUuid(),
      department: zf.optStr(40),
      relatedType: zf.optStr(40),
      relatedId: zf.optUuid(),
      recurrence,
      parentId: zf.optUuid(),
    }),
    form,
    async (input) => {
      const ctx = await staffAction("tasks.create");
      const db = await getDb();
      if (input.parentId) await loadTask(ctx.orgId, input.parentId, ctx);
      const t = await createTask(db, { orgId: ctx.orgId, userId: ctx.userId }, {
        title: input.title,
        description: input.description,
        priority: input.priority,
        dueAt: await dueFrom(ctx.orgId, input.dueDate, input.dueTime),
        assignedTo: input.assignedTo,
        department: input.department,
        relatedType: input.relatedType,
        relatedId: input.relatedId,
        recurrence: input.recurrence,
        parentId: input.parentId,
        locationId: ctx.locationIds && ctx.locationIds.length === 1 ? ctx.locationIds[0] : null,
      });
      revalidatePath("/admin/tasks");
      if (input.parentId) revalidatePath(`/admin/tasks/${input.parentId}`);
      return { message: input.parentId ? "Subtask added." : "Task created.", data: { id: t.id } };
    },
  );
}

export async function setTaskStatusAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid(), status: z.enum(["todo", "in_progress", "done", "cancelled"]) }), form, async ({ id, status }) => {
    const ctx = await staffAction("tasks.update");
    const t = await loadTask(ctx.orgId, id, ctx);
    if (ctx.roleKey === "installer" && t.assignedTo !== ctx.userId) throw forbidden("You can only update tasks assigned to you.");
    const db = await getDb();
    const res = await db.transaction(async (tx) => setTaskStatus(tx, { orgId: ctx.orgId, userId: ctx.userId }, id, status));
    revalidatePath("/admin/tasks");
    revalidatePath(`/admin/tasks/${id}`);
    return { message: res.next ? `Done — next occurrence scheduled.` : "Status updated.", data: res.next ? { nextId: res.next.id } : undefined };
  });
}

export async function updateTaskAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({ id: zf.uuid(), title: zf.req("Title", 200), description: zf.optStr(4000), priority, dueDate: zf.optDate(), dueTime: zf.optStr(5), assignedTo: zf.optUuid(), department: zf.optStr(40), recurrence }),
    form,
    async (input) => {
      const ctx = await staffAction("tasks.update");
      await loadTask(ctx.orgId, input.id, ctx);
      const db = await getDb();
      await updateTask(db, { orgId: ctx.orgId, userId: ctx.userId }, input.id, { title: input.title, description: input.description, priority: input.priority, dueAt: await dueFrom(ctx.orgId, input.dueDate, input.dueTime), assignedTo: input.assignedTo, department: input.department, recurrence: input.recurrence });
      revalidatePath(`/admin/tasks/${input.id}`);
      revalidatePath("/admin/tasks");
      return { message: "Task saved." };
    },
  );
}

export async function addCommentAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid(), body: zf.req("Comment", 4000) }), form, async ({ id, body }) => {
    const ctx = await staffAction("tasks.view");
    await loadTask(ctx.orgId, id, ctx);
    const db = await getDb();
    await addComment(db, { orgId: ctx.orgId, userId: ctx.userId }, id, body);
    revalidatePath(`/admin/tasks/${id}`);
    return { message: "Comment added." };
  });
}

export async function deleteTaskAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("tasks.delete");
    const t = await loadTask(ctx.orgId, id, ctx);
    const db = await getDb();
    await db.delete(tasks).where(eq(tasks.id, id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "task.delete", entityType: "task", entityId: id, summary: `Task deleted: ${t.title}`, before: t });
    revalidatePath("/admin/tasks");
    return { message: "Task deleted." };
  });
}

export async function searchRelatedAction(type: string, q: string) {
  const ctx = await staffAction("tasks.create");
  if (q.trim().length < 2) return [];
  const db = await getDb();
  return searchRelated(db, ctx.orgId, type, q.slice(0, 80));
}
