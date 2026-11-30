"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { staffAction, canAccessLocation } from "@/lib/auth/session";
import { zf } from "@/lib/action";
import { JOB_FLOW, JOB_STATUS_LABELS, getJob, startQc, transitionJob } from "@/lib/services/jobs";
import type { JobStatus } from "@/lib/db/schema";
import { AppError, errorMessage, forbidden } from "@/lib/errors";
import { kickJobs } from "@/lib/jobs-runner";

/** Board drag: normal workflow moves only. Overrides go through the job page. */
export async function moveJobOnBoard(input: { jobId: string; to: string }): Promise<{ ok: boolean; error?: string; message?: string }> {
  try {
    const parsed = z.object({ jobId: zf.uuid(), to: z.enum(Object.keys(JOB_STATUS_LABELS) as [JobStatus, ...JobStatus[]]) }).safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid move." };
    const ctx = await staffAction("jobs.update");
    const db = await getDb();
    const job = await getJob(db, ctx.orgId, parsed.data.jobId);
    if (!canAccessLocation(ctx, job.locationId)) throw forbidden();
    const to = parsed.data.to;
    if (!JOB_FLOW[job.status].includes(to)) {
      return { ok: false, error: `${job.number}: "${JOB_STATUS_LABELS[job.status]}" can't move straight to "${JOB_STATUS_LABELS[to]}". Open the job to override with a reason.` };
    }
    const actor = { orgId: ctx.orgId, userId: ctx.userId, canOverride: false };
    await db.transaction(async (tx) => {
      if (to === "quality_inspection" && job.status === "installation") await startQc(tx, actor, job.id);
      else await transitionJob(tx, actor, job.id, to);
    });
    kickJobs();
    revalidatePath("/admin/production");
    revalidatePath(`/admin/jobs/${job.id}`);
    return { ok: true, message: `${job.number} → ${JOB_STATUS_LABELS[to]}` };
  } catch (err) {
    return { ok: false, error: err instanceof AppError ? err.message : errorMessage(err) };
  }
}
