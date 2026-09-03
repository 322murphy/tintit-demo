"use server";

import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { leads, pipelineStages } from "@/lib/db/schema";
import { requireStaff } from "@/lib/actions/auth";
import { logActivity } from "@/lib/activity";

export async function moveLeadStage(leadId: string, stageId: string) {
  const user = await requireStaff();
  const db = await getDb();
  const [stage] = await db.select().from(pipelineStages).where(eq(pipelineStages.id, stageId)).limit(1);
  if (!stage) throw new Error("Unknown stage");
  const status =
    (stage.slug.replace("-", "_") as typeof leads.$inferSelect.status) || undefined;
  await db
    .update(leads)
    .set({
      pipelineStageId: stageId,
      lastActivityAt: new Date(),
      updatedAt: new Date(),
      status: ["new", "contacted", "quote_sent", "follow_up", "booked", "checked_in", "in_progress", "ready_for_pickup", "completed", "lost"].includes(stage.slug.replaceAll("-", "_"))
        ? (stage.slug.replaceAll("-", "_") as typeof leads.$inferSelect.status)
        : undefined,
    })
    .where(eq(leads.id, leadId));
  await logActivity({
    type: "pipeline.changed",
    summary: `Moved to ${stage.name}`,
    actorId: user.id,
    leadId,
  });
  void status;
}
