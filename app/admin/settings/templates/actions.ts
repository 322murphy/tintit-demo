"use server";

import { revalidatePath } from "next/cache";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { automations, inspectionTemplates, messageTemplates } from "@/lib/db/schema";
import { staffAction } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { audit } from "@/lib/services/core";
import { badRequest, notFound } from "@/lib/errors";
import { slugify } from "@/lib/utils";

const templateSchema = z.object({
  id: zf.optUuid(),
  key: z.string().trim().max(60).default(""),
  name: zf.req("Name", 120),
  channel: z.enum(["email", "sms"]),
  category: z.enum(["transactional", "marketing"]),
  subject: zf.optStr(200),
  body: zf.req("Message body", 5000),
  isActive: zf.bool(),
});

export async function saveMessageTemplate(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(templateSchema, form, async (i) => {
    const ctx = await staffAction("settings.update");
    const key = slugify(i.key || i.name).replace(/-/g, "_");
    if (!key) throw badRequest("Enter a template key.", { key: "Required" });
    if (i.channel === "email" && !i.subject) throw badRequest("Email templates need a subject.", { subject: "Required for email" });
    if (i.channel === "sms" && i.body.length > 1600) throw badRequest("SMS messages are limited to 1,600 characters (10 segments).", { body: "Too long for SMS" });
    const unbalanced = (i.body.match(/\{\{/g)?.length ?? 0) !== (i.body.match(/\}\}/g)?.length ?? 0);
    if (unbalanced) throw badRequest("A variable is missing its closing braces — use {{variable}}.", { body: "Check {{ }} pairs" });
    const db = await getDb();
    const [dupe] = await db
      .select({ id: messageTemplates.id })
      .from(messageTemplates)
      .where(and(eq(messageTemplates.orgId, ctx.orgId), eq(messageTemplates.key, key), eq(messageTemplates.channel, i.channel), i.id ? ne(messageTemplates.id, i.id) : undefined))
      .limit(1);
    if (dupe) throw badRequest(`A ${i.channel} template with key “${key}” already exists.`, { key: "Already in use for this channel" });
    const values = { key, name: i.name, channel: i.channel, category: i.category, subject: i.channel === "email" ? i.subject : null, body: i.body, isActive: i.isActive, updatedAt: new Date() };
    let id = i.id;
    if (i.id) {
      const [before] = await db.select().from(messageTemplates).where(and(eq(messageTemplates.id, i.id), eq(messageTemplates.orgId, ctx.orgId))).limit(1);
      if (!before) throw notFound("Template");
      await db.update(messageTemplates).set(values).where(eq(messageTemplates.id, i.id));
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "template.update", entityType: "message_template", entityId: i.id, summary: `Template “${i.name}” (${i.channel}) updated`, before, after: values });
    } else {
      const [created] = await db.insert(messageTemplates).values({ orgId: ctx.orgId, ...values }).returning();
      id = created.id;
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "template.create", entityType: "message_template", entityId: created.id, summary: `Template “${i.name}” (${i.channel}) created`, after: values });
    }
    revalidatePath("/admin/settings/templates");
    return { message: "Template saved.", data: { id } };
  });
}

export async function deleteMessageTemplate(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("settings.update");
    const db = await getDb();
    const [t] = await db.select().from(messageTemplates).where(and(eq(messageTemplates.id, id), eq(messageTemplates.orgId, ctx.orgId))).limit(1);
    if (!t) throw notFound("Template");
    const autos = await db.select().from(automations).where(eq(automations.orgId, ctx.orgId));
    const users = autos.filter((a) => a.steps.some((s) => s.type === "send_message" && s.params.template === t.key && (s.params.channel ?? "sms") === t.channel));
    const reviewUse = t.key === "review_request" && autos.some((a) => a.steps.some((s) => s.type === "request_review"));
    if (users.length || reviewUse) throw badRequest(`Used by automation${users.length === 1 ? "" : "s"}: ${[...users.map((a) => a.name), ...(reviewUse ? ["review invitations"] : [])].join(", ")}. Deactivate it instead, or change those automations first.`);
    await db.delete(messageTemplates).where(eq(messageTemplates.id, id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "template.delete", entityType: "message_template", entityId: id, summary: `Template “${t.name}” (${t.channel}) deleted`, before: t });
    revalidatePath("/admin/settings/templates");
    return { message: "Template deleted." };
  });
}

const itemSchema = z.object({ key: z.string(), label: z.string().trim().min(1, "Every item needs a label").max(160), required: z.boolean() });

export async function saveInspectionTemplate(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({ id: zf.optUuid(), name: zf.req("Name", 120), kind: z.enum(["checkin", "qc"]), appliesTo: z.enum(["automotive", "architectural"]), items: z.string().max(20000), isActive: zf.bool() }),
    form,
    async (i) => {
      const ctx = await staffAction("settings.update");
      let parsed: unknown;
      try {
        parsed = JSON.parse(i.items || "[]");
      } catch {
        throw badRequest("The checklist could not be read. Reload and try again.");
      }
      const items = z.array(itemSchema).max(60).safeParse(parsed);
      if (!items.success) throw badRequest(items.error.issues[0]?.message ?? "Check the checklist items.", { items: "Check the checklist items" });
      const seen = new Set<string>();
      const clean = items.data.map((it) => {
        let key = slugify(it.key || it.label).replace(/-/g, "_").slice(0, 40) || "item";
        while (seen.has(key)) key = `${key}_2`;
        seen.add(key);
        return { key, label: it.label, required: it.required };
      });
      if (i.kind === "qc" && i.isActive && !clean.some((c) => c.required)) throw badRequest("An active quality inspection needs at least one required item.", { items: "Add a required item" });
      const db = await getDb();
      const values = { name: i.name, kind: i.kind, appliesTo: i.appliesTo, items: clean, isActive: i.isActive };
      if (i.id) {
        const [before] = await db.select().from(inspectionTemplates).where(and(eq(inspectionTemplates.id, i.id), eq(inspectionTemplates.orgId, ctx.orgId))).limit(1);
        if (!before) throw notFound("Checklist");
        await db.update(inspectionTemplates).set(values).where(eq(inspectionTemplates.id, i.id));
        await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "inspection_template.update", entityType: "inspection_template", entityId: i.id, summary: `Checklist “${i.name}” updated (${clean.length} items)`, before, after: values });
      } else {
        const [created] = await db.insert(inspectionTemplates).values({ orgId: ctx.orgId, ...values }).returning();
        await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "inspection_template.create", entityType: "inspection_template", entityId: created.id, summary: `Checklist “${i.name}” created`, after: values });
      }
      revalidatePath("/admin/settings/workflow");
      return { message: "Checklist saved. New inspections use it; existing inspections keep their items." };
    },
  );
}
