"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { savedViews } from "@/lib/db/schema";
import { staffAction } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { getReport } from "@/lib/services/reports";
import { badRequest, notFound } from "@/lib/errors";

const ALLOWED_PARAMS = ["range", "from", "to", "location", "category", "employee"];

export async function saveReportViewAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ name: zf.req("Name", 80), reportKey: zf.req("Report", 60), query: zf.str(500) }), form, async (input) => {
    const ctx = await staffAction("reports.view");
    if (!getReport(input.reportKey)) throw badRequest("Unknown report.");
    const incoming = new URLSearchParams(input.query);
    const clean = new URLSearchParams();
    for (const k of ALLOWED_PARAMS) {
      const v = incoming.get(k);
      if (v) clean.set(k, v.slice(0, 60));
    }
    const db = await getDb();
    await db.insert(savedViews).values({ orgId: ctx.orgId, userId: ctx.userId, module: "reports", name: input.name, query: `${input.reportKey}?${clean.toString()}` });
    revalidatePath("/admin/reports");
    return { message: `Saved “${input.name}”.` };
  });
}

export async function deleteReportViewAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("reports.view");
    const db = await getDb();
    const [v] = await db.select().from(savedViews).where(and(eq(savedViews.id, id), eq(savedViews.orgId, ctx.orgId), eq(savedViews.userId, ctx.userId), eq(savedViews.module, "reports"))).limit(1);
    if (!v) throw notFound("Saved report");
    await db.delete(savedViews).where(eq(savedViews.id, v.id));
    revalidatePath("/admin/reports");
    return { message: "Saved report removed." };
  });
}
