"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { notifications } from "@/lib/db/schema";
import { staffAction } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { notFound } from "@/lib/errors";

export async function markNotificationRead(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid(), unread: zf.bool() }), form, async ({ id, unread }) => {
    const ctx = await staffAction();
    const db = await getDb();
    const res = await db
      .update(notifications)
      .set({ readAt: unread ? null : new Date() })
      .where(and(eq(notifications.id, id), eq(notifications.orgId, ctx.orgId), or(eq(notifications.userId, ctx.userId), and(isNull(notifications.userId), inArray(notifications.roleKey, [ctx.roleKey])))))
      .returning({ id: notifications.id });
    if (!res.length) throw notFound("Notification");
    revalidatePath("/admin", "layout");
    return { message: unread ? "Marked unread." : "Marked read." };
  });
}

export async function markAllRead(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({}), form, async () => {
    const ctx = await staffAction();
    const db = await getDb();
    const res = await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.orgId, ctx.orgId), isNull(notifications.readAt), or(eq(notifications.userId, ctx.userId), and(isNull(notifications.userId), inArray(notifications.roleKey, [ctx.roleKey])))))
      .returning({ id: notifications.id });
    revalidatePath("/admin", "layout");
    return { message: `${res.length} notification${res.length === 1 ? "" : "s"} marked read.` };
  });
}
