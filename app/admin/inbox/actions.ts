"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, type DbOrTx } from "@/lib/db";
import { conversations } from "@/lib/db/schema";
import { staffAction, canAccessLocation, type Ctx } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { logActivity, orgTimezone } from "@/lib/services/core";
import { sendToCustomer } from "@/lib/services/messaging";
import { addInternalNote, assignConversation, loadConversation, markConversationRead, setConversationStatus, setFollowUp } from "@/lib/services/inbox";
import { badRequest, forbidden } from "@/lib/errors";
import { zonedToUtc } from "@/lib/dates";

async function scoped(db: DbOrTx, ctx: Ctx, id: string) {
  const conv = await loadConversation(db, ctx.orgId, id);
  if (!canAccessLocation(ctx, conv.locationId)) throw forbidden();
  return conv;
}

const sendSchema = z.object({
  conversationId: zf.uuid(),
  channel: z.enum(["sms", "email", "note"]),
  subject: zf.optStr(200),
  body: zf.req("Message", 4000),
  templateKey: zf.optStr(80),
});

export async function sendInboxMessage(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(sendSchema, form, async (input) => {
    const ctx = await staffAction("inbox.create");
    const db = await getDb();
    const conv = await scoped(db, ctx, input.conversationId);
    if (input.channel === "note") {
      await addInternalNote(db, { orgId: ctx.orgId, userId: ctx.userId }, conv.id, input.body);
      revalidatePath("/admin/inbox");
      return { message: "Internal note added." };
    }
    if (!conv.customerId) throw badRequest("This conversation has no customer, so only internal notes can be added.");
    if (input.channel === "sms" && input.body.length > 1600) throw badRequest("Text messages are limited to 1,600 characters.", { body: "Too long for SMS" });
    const msg = await db.transaction(async (tx) => {
      const m = await sendToCustomer(tx, {
        orgId: ctx.orgId,
        customerId: conv.customerId!,
        channel: input.channel as "sms" | "email",
        category: "conversational",
        subject: input.channel === "email" ? (input.subject ?? "Message from our team") : null,
        body: input.body,
        templateKey: input.templateKey,
        userId: ctx.userId,
        conversationId: conv.id,
        leadId: conv.leadId,
        jobId: conv.jobId,
      });
      await tx.update(conversations).set({ unreadCount: 0, status: "open", assignedTo: conv.assignedTo ?? ctx.userId }).where(eq(conversations.id, conv.id));
      await logActivity(tx, { orgId: ctx.orgId, type: "message.sent", summary: `${input.channel === "sms" ? "Text" : "Email"} sent from inbox (${m.status.replace(/_/g, " ")})`, body: input.body.slice(0, 500), customerId: conv.customerId, leadId: conv.leadId, jobId: conv.jobId, userId: ctx.userId });
      return m;
    });
    revalidatePath("/admin/inbox");
    const delivered = ["sent", "delivered", "queued"].includes(msg.status);
    return { message: delivered ? "Message sent." : (msg.error ?? `Message ${msg.status.replace(/_/g, " ")}.`), data: { status: msg.status } };
  });
}

export async function assignConversationAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ conversationId: zf.uuid(), assignedTo: zf.optUuid() }), form, async (input) => {
    const ctx = await staffAction("inbox.update");
    const db = await getDb();
    const conv = await scoped(db, ctx, input.conversationId);
    const name = await assignConversation(db, { orgId: ctx.orgId, userId: ctx.userId }, conv.id, input.assignedTo);
    revalidatePath("/admin/inbox");
    return { message: input.assignedTo ? `Assigned to ${name}.` : "Unassigned." };
  });
}

export async function setConversationStatusAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ conversationId: zf.uuid(), status: z.enum(["open", "closed"]) }), form, async (input) => {
    const ctx = await staffAction("inbox.update");
    const db = await getDb();
    const conv = await scoped(db, ctx, input.conversationId);
    await setConversationStatus(db, { orgId: ctx.orgId, userId: ctx.userId }, conv.id, input.status);
    revalidatePath("/admin/inbox");
    return { message: input.status === "closed" ? "Conversation closed." : "Conversation reopened." };
  });
}

export async function setFollowUpAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({ conversationId: zf.uuid(), followUpAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/, "Pick a date and time").or(z.literal("")), note: zf.optStr(120), clear: zf.bool() }),
    form,
    async (input) => {
      const ctx = await staffAction("inbox.update");
      const db = await getDb();
      const conv = await scoped(db, ctx, input.conversationId);
      if (input.clear) {
        await setFollowUp(db, { orgId: ctx.orgId, userId: ctx.userId }, conv.id, null);
        revalidatePath("/admin/inbox");
        return { message: "Reminder cleared." };
      }
      if (!input.followUpAt) throw badRequest("Pick a date and time.", { followUpAt: "Required" });
      const [d, t] = input.followUpAt.split("T");
      const at = zonedToUtc(d, t.slice(0, 5), await orgTimezone(db, ctx.orgId));
      if (at.getTime() < Date.now() - 60_000) throw badRequest("Choose a time in the future.", { followUpAt: "Must be in the future" });
      await db.transaction(async (tx) => setFollowUp(tx, { orgId: ctx.orgId, userId: ctx.userId }, conv.id, at, input.note));
      revalidatePath("/admin/inbox");
      return { message: "Reminder set and a follow-up task was created." };
    },
  );
}

export async function markReadAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ conversationId: zf.uuid() }), form, async (input) => {
    const ctx = await staffAction("inbox.view");
    const db = await getDb();
    const conv = await scoped(db, ctx, input.conversationId);
    await markConversationRead(db, ctx.orgId, conv.id);
    revalidatePath("/admin/inbox");
    return { message: "Marked as read." };
  });
}
