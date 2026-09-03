import { and, eq, isNull, lte, or } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  automations,
  automationEvents,
  automationRuns,
  conversations,
  leads,
  messages,
  notes,
  notifications,
  pipelineStages,
  profiles,
  tasks,
} from "@/lib/db/schema";
import { logActivity } from "@/lib/activity";
import { sendEmail, sendSms } from "@/lib/integrations/messaging";
import { stageSlugForEvent } from "@/lib/pipeline/stages";
import {
  evalConditions,
  interpolate,
  type AutomationAction,
  type AutomationContext,
  type AutomationDefinition,
} from "@/lib/automations/types";
import { integrationStatus } from "@/lib/env";
import { inngest } from "@/lib/inngest/client";
import { getEnv } from "@/lib/env";

export async function emitDomainEvent(name: string, payload: Record<string, unknown>) {
  const db = await getDb();
  await db.insert(automationEvents).values({ name, payload });
  await logActivity({
    type: name,
    summary: name.replace(/\./g, " "),
    customerId: (payload.customerId as string) ?? null,
    leadId: (payload.leadId as string) ?? null,
    quoteId: (payload.quoteId as string) ?? null,
    appointmentId: (payload.appointmentId as string) ?? null,
    jobId: (payload.jobId as string) ?? null,
    invoiceId: (payload.invoiceId as string) ?? null,
    metadata: payload,
  });
  await autoMovePipeline(name, payload);
  await cancelStoppedRuns(name, payload);
  await enqueueAutomations(name, payload);

  const env = getEnv();
  if (env.INNGEST_EVENT_KEY) {
    try {
      await inngest.send({ name, data: payload });
    } catch (error) {
      await db.insert(automationRuns).values({
        automationId: (await ensureSystemAutomation()).id,
        trigger: name,
        status: "failed",
        idempotencyKey: `inngest-send:${name}:${Date.now()}`,
        error: error instanceof Error ? error.message : "inngest send failed",
        customerId: (payload.customerId as string) ?? null,
      });
    }
  }

  await processDueAutomationRuns();
}

async function ensureSystemAutomation() {
  const db = await getDb();
  const [existing] = await db.select().from(automations).where(eq(automations.slug, "system")).limit(1);
  if (existing) return existing;
  const [created] = await db
    .insert(automations)
    .values({
      name: "System",
      slug: "system",
      trigger: "system",
      enabled: false,
      definition: {},
    })
    .returning();
  return created;
}

export async function autoMovePipeline(event: string, payload: Record<string, unknown>) {
  const leadId = payload.leadId as string | undefined;
  if (!leadId) return;
  const slug = stageSlugForEvent(event);
  if (!slug) return;
  const db = await getDb();
  const [stage] = await db.select().from(pipelineStages).where(eq(pipelineStages.slug, slug)).limit(1);
  if (!stage) return;
  const statusMap: Record<string, "new" | "contacted" | "quote_sent" | "follow_up" | "booked" | "checked_in" | "in_progress" | "ready_for_pickup" | "completed" | "lost"> = {
    new_lead: "new",
    contacted: "contacted",
    quote_sent: "quote_sent",
    follow_up: "follow_up",
    booked: "booked",
    checked_in: "checked_in",
    in_progress: "in_progress",
    ready_for_pickup: "ready_for_pickup",
    completed: "completed",
    lost: "lost",
  };
  await db
    .update(leads)
    .set({
      pipelineStageId: stage.id,
      status: statusMap[slug] ?? undefined,
      lastActivityAt: new Date(),
      updatedAt: new Date(),
      followUpStoppedAt: slug === "booked" || slug === "completed" ? new Date() : undefined,
    })
    .where(eq(leads.id, leadId));
}

async function cancelStoppedRuns(event: string, payload: Record<string, unknown>) {
  const db = await getDb();
  const defs = await db.select().from(automations).where(eq(automations.enabled, true));
  const leadId = payload.leadId as string | undefined;
  const customerId = payload.customerId as string | undefined;
  for (const def of defs) {
    const stops = def.stopOnEvents ?? [];
    if (!stops.includes(event)) continue;
    await db
      .update(automationRuns)
      .set({ status: "cancelled", finishedAt: new Date(), error: `Stopped by ${event}` })
      .where(
        and(
          eq(automationRuns.automationId, def.id),
          eq(automationRuns.status, "pending"),
          leadId ? eq(automationRuns.leadId, leadId) : customerId ? eq(automationRuns.customerId, customerId) : eq(automationRuns.automationId, def.id),
        ),
      );
  }
}

async function enqueueAutomations(event: string, payload: Record<string, unknown>) {
  const db = await getDb();
  const defs = await db
    .select()
    .from(automations)
    .where(and(eq(automations.enabled, true), eq(automations.trigger, event)));

  const ctx: AutomationContext = { ...payload, now: new Date().toISOString() };

  for (const def of defs) {
    const definition = def.definition as AutomationDefinition;
    if (!evalConditions(definition.conditions, ctx)) continue;
    let offset = 0;
    for (const [index, step] of (definition.steps ?? []).entries()) {
      offset += step.delayMinutes ?? 0;
      const scheduledFor = new Date(Date.now() + offset * 60 * 1000);
      const idempotencyKey = `${def.slug}:${event}:${payload.leadId ?? payload.customerId ?? payload.quoteId ?? "na"}:${index}`;
      await db
        .insert(automationRuns)
        .values({
          automationId: def.id,
          trigger: event,
          customerId: (payload.customerId as string) ?? null,
          leadId: (payload.leadId as string) ?? null,
          quoteId: (payload.quoteId as string) ?? null,
          appointmentId: (payload.appointmentId as string) ?? null,
          jobId: (payload.jobId as string) ?? null,
          status: "pending",
          idempotencyKey,
          scheduledFor,
        })
        .onConflictDoNothing();
    }
  }
}

export async function processDueAutomationRuns(limit = 50) {
  const db = await getDb();
  const due = await db
    .select()
    .from(automationRuns)
    .where(
      and(
        eq(automationRuns.status, "pending"),
        or(isNull(automationRuns.scheduledFor), lte(automationRuns.scheduledFor, new Date())),
      ),
    )
    .limit(limit);

  for (const run of due) {
    await executeRun(run.id);
  }
}

export async function executeRun(runId: string) {
  const db = await getDb();
  const [run] = await db.select().from(automationRuns).where(eq(automationRuns.id, runId)).limit(1);
  if (!run || run.status !== "pending") return;
  const [def] = await db.select().from(automations).where(eq(automations.id, run.automationId)).limit(1);
  if (!def) return;

  await db
    .update(automationRuns)
    .set({ status: "running", startedAt: new Date(), attempts: run.attempts + 1 })
    .where(eq(automationRuns.id, runId));

  try {
    const definition = def.definition as AutomationDefinition;
    const stepIndex = Number(run.idempotencyKey.split(":").pop() ?? "0");
    const step = definition.steps?.[stepIndex];
    if (!step) {
      await db
        .update(automationRuns)
        .set({ status: "skipped", finishedAt: new Date(), error: "Missing step" })
        .where(eq(automationRuns.id, runId));
      return;
    }
    const ctx: AutomationContext = {
      customerId: run.customerId,
      leadId: run.leadId,
      quoteId: run.quoteId,
      appointmentId: run.appointmentId,
      jobId: run.jobId,
    };
    const result = await dispatchAction(step, ctx, run);
    await db
      .update(automationRuns)
      .set({
        status: result.status,
        error: result.error ?? null,
        finishedAt: new Date(),
      })
      .where(eq(automationRuns.id, runId));
  } catch (error) {
    await db
      .update(automationRuns)
      .set({
        status: "failed",
        error: error instanceof Error ? error.message : "Automation failed",
        finishedAt: new Date(),
      })
      .where(eq(automationRuns.id, runId));
  }
}

async function dispatchAction(
  action: AutomationAction,
  ctx: AutomationContext,
  run: typeof automationRuns.$inferSelect,
): Promise<{ status: "succeeded" | "failed" | "not_configured" | "skipped"; error?: string }> {
  const db = await getDb();
  const params = action.params ?? {};

  switch (action.type) {
    case "send_sms": {
      const to = String(params.to ?? ctx.phone ?? "");
      if (!to) return { status: "skipped", error: "No phone" };
      const result = await sendSms(to, String(params.body ?? ""), { ...ctx, ...params });
      await logOutboundMessage({
        customerId: run.customerId,
        channel: "sms",
        to,
        body: interpolate(String(params.body ?? ""), { ...ctx, ...params }),
        result,
      });
      return { status: result.status === "sent" ? "succeeded" : result.status, error: result.error };
    }
    case "send_email": {
      const to = String(params.to ?? ctx.email ?? "");
      if (!to) return { status: "skipped", error: "No email" };
      const result = await sendEmail({
        to,
        subject: String(params.subject ?? "TINT it"),
        html: String(params.html ?? params.body ?? ""),
        ctx: { ...ctx, ...params },
      });
      await logOutboundMessage({
        customerId: run.customerId,
        channel: "email",
        to,
        body: interpolate(String(params.html ?? params.body ?? ""), { ...ctx, ...params }),
        result,
      });
      return { status: result.status === "sent" ? "succeeded" : result.status, error: result.error };
    }
    case "create_task": {
      await db.insert(tasks).values({
        title: interpolate(String(params.title ?? "Follow up"), ctx),
        description: params.description ? interpolate(String(params.description), ctx) : null,
        customerId: run.customerId,
        leadId: run.leadId,
        jobId: run.jobId,
        dueAt: params.dueMinutes
          ? new Date(Date.now() + Number(params.dueMinutes) * 60 * 1000)
          : new Date(),
        priority: "high",
      });
      return { status: "succeeded" };
    }
    case "notify_employee":
    case "notify_manager": {
      const role = action.type === "notify_manager" ? "manager" : undefined;
      const staff = await db.select().from(profiles).where(eq(profiles.active, true));
      const targets = staff.filter((p) =>
        action.type === "notify_manager" ? p.role === "owner" || p.role === "manager" : Boolean(role) || p.role !== "customer",
      );
      for (const person of targets) {
        if (person.role === "customer") continue;
        if (action.type === "notify_employee" && !["owner", "manager", "sales", "front_desk"].includes(person.role)) {
          continue;
        }
        await db.insert(notifications).values({
          profileId: person.id,
          title: interpolate(String(params.title ?? "Needs attention"), ctx),
          body: interpolate(String(params.body ?? ""), ctx),
          href: String(params.href ?? "/app"),
          kind: "alert",
        });
      }
      return { status: "succeeded" };
    }
    case "add_note": {
      await db.insert(notes).values({
        customerId: run.customerId,
        leadId: run.leadId,
        jobId: run.jobId,
        body: interpolate(String(params.body ?? ""), ctx),
        internal: true,
      });
      return { status: "succeeded" };
    }
    case "move_pipeline": {
      if (run.leadId && params.event) {
        await autoMovePipeline(String(params.event), { leadId: run.leadId });
      }
      return { status: "succeeded" };
    }
    case "stop_automation": {
      if (run.leadId) {
        await db
          .update(automationRuns)
          .set({ status: "cancelled", finishedAt: new Date() })
          .where(and(eq(automationRuns.leadId, run.leadId), eq(automationRuns.status, "pending")));
      }
      return { status: "succeeded" };
    }
    default:
      return { status: "skipped", error: `Action ${action.type} requires a later workflow step` };
  }
}

async function logOutboundMessage(input: {
  customerId: string | null;
  channel: "sms" | "email";
  to: string;
  body: string;
  result: { status: string; providerId?: string; error?: string };
}) {
  if (!input.customerId) return;
  const db = await getDb();
  let [convo] = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.customerId, input.customerId), eq(conversations.channel, input.channel)))
    .limit(1);
  if (!convo) {
    [convo] = await db
      .insert(conversations)
      .values({ customerId: input.customerId, channel: input.channel })
      .returning();
  }
  await db.insert(messages).values({
    conversationId: convo.id,
    customerId: input.customerId,
    channel: input.channel,
    direction: "outbound",
    status:
      input.result.status === "sent"
        ? "sent"
        : input.result.status === "not_configured"
          ? "not_configured"
          : "failed",
    toAddress: input.to,
    body: input.body,
    providerId: input.result.providerId,
    failureReason: input.result.error,
  });
  await db
    .update(conversations)
    .set({ lastMessageAt: new Date(), updatedAt: new Date() })
    .where(eq(conversations.id, convo.id));
}

export function messagingHealth() {
  return integrationStatus();
}
