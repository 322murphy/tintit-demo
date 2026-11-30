"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { staffAction } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { publishFeedbackAsTestimonial, saveFeedbackResponse, setFeedbackStatus } from "@/lib/services/marketing";

function refresh(id: string) {
  revalidatePath("/admin/reputation", "layout");
  revalidatePath(`/admin/reputation/feedback/${id}`);
}

export async function setFeedbackStatusAction(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid(), status: z.enum(["new", "reviewed", "complaint_open"]) }), form, async ({ id, status }) => {
    const ctx = await staffAction("reputation.update");
    const db = await getDb();
    await setFeedbackStatus(db, ctx, id, status);
    refresh(id);
    return { message: status === "complaint_open" ? "Complaint opened. Resolve it with a note when handled." : status === "reviewed" ? "Marked reviewed." : "Marked new." };
  });
}

export async function resolveFeedbackAction(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid(), resolutionNote: zf.req("Resolution note", 4000) }), form, async ({ id, resolutionNote }) => {
    const ctx = await staffAction("reputation.update");
    const db = await getDb();
    await setFeedbackStatus(db, ctx, id, "resolved", resolutionNote);
    refresh(id);
    return { message: "Resolved and recorded." };
  });
}

export async function saveFeedbackResponseAction(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid(), responseDraft: zf.optStr(4000), canPublish: zf.bool() }), form, async ({ id, responseDraft, canPublish }) => {
    const ctx = await staffAction("reputation.update");
    const db = await getDb();
    await saveFeedbackResponse(db, ctx, id, { responseDraft, canPublish });
    refresh(id);
    return { message: "Saved. Responses are never sent automatically — copy it into your reply." };
  });
}

export async function publishAsTestimonialAction(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("reputation.update");
    await staffAction("cms.create");
    const db = await getDb();
    await publishFeedbackAsTestimonial(db, ctx, id);
    refresh(id);
    revalidatePath("/admin/cms/testimonials");
    return { message: "Created a verified testimonial pending approval in Website CMS → Testimonials." };
  });
}
