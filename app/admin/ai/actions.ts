"use server";

import { getDb } from "@/lib/db";
import { staffAction } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { orgTimezone } from "@/lib/services/core";
import { answerQuestion, type AssistantAnswer } from "@/lib/services/ai-assistant";
import { getSetting } from "@/lib/settings";
import { rateLimit } from "@/lib/rate-limit";
import { errorMessage } from "@/lib/errors";

export type AskResult = { ok: true; answer: AssistantAnswer } | { ok: false; error: string };

export async function askAssistant(prompt: string): Promise<AskResult> {
  try {
    const ctx = await staffAction("ai.view");
    const text = String(prompt ?? "").trim();
    if (!text) return { ok: false, error: "Type a question first." };
    if (text.length > 500) return { ok: false, error: "Please keep questions under 500 characters." };
    const db = await getDb();
    const settings = await getSetting(db, ctx.orgId, "ai");
    if (!settings.internalEnabled) return { ok: false, error: "The internal assistant is turned off in Settings → AI." };
    const rl = rateLimit(`ai:internal:${ctx.userId}`, 30, 600);
    if (!rl.ok) return { ok: false, error: `You’ve reached 30 questions in 10 minutes. Try again in ${Math.ceil((rl.retryAfterSec ?? 60) / 60)} min.` };
    const tz = await orgTimezone(db, ctx.orgId);
    const answer = await answerQuestion(db, { orgId: ctx.orgId, userId: ctx.userId, permissions: ctx.permissions, locationIds: await scopedLocationIds(ctx) }, text, tz);
    return { ok: true, answer };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}
