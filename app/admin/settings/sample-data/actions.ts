"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { staffAction } from "@/lib/auth/session";
import { runAction, type ActionState } from "@/lib/action";
import { badRequest } from "@/lib/errors";
import { assertOwner } from "@/lib/services/settings-admin";
import { purgeSampleData } from "@/lib/services/sample-data";

export async function removeSampleData(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ confirm: z.string().trim() }), form, async ({ confirm }) => {
    const ctx = await staffAction("settings.view");
    assertOwner(ctx);
    if (confirm !== "DELETE") throw badRequest("Type DELETE (in capitals) to confirm.", { confirm: "Type DELETE" });
    const db = await getDb();
    const result = await purgeSampleData(db, { orgId: ctx.orgId, userId: ctx.userId });
    revalidatePath("/admin", "layout");
    return { message: `Removed ${result.total} sample records.`, data: { removed: result.removed } };
  });
}
