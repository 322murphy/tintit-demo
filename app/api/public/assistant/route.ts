import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { getPublicOrg } from "@/lib/services/core";
import { getFeatureFlags } from "@/lib/services/site";
import { answerPublicQuestion } from "@/lib/services/public-assistant";
import { getSetting } from "@/lib/settings";

const bodySchema = z.object({ message: z.string().trim().min(1, "Type a question.").max(1000, "Please keep questions under 1,000 characters.") });

function ipOf(req: NextRequest) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
}

export async function POST(req: NextRequest) {
  const limit = rateLimit(`assistant:${ipOf(req)}`, 20, 600);
  if (!limit.ok) {
    return NextResponse.json({ error: "You've asked a lot of questions in a short time. Please wait a few minutes, or call us." }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSec ?? 60) } });
  }
  const raw = await req.text();
  if (raw.length > 4000) return NextResponse.json({ error: "Message too long." }, { status: 413 });
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, { status: 400 });

  const db = await getDb();
  const org = await getPublicOrg(db);
  const [flags, ai] = [await getFeatureFlags(db, org.id), await getSetting(db, org.id, "ai")];
  if (flags.public_assistant !== true || !ai.publicEnabled) return NextResponse.json({ error: "The assistant is not available." }, { status: 404 });

  try {
    const answer = await answerPublicQuestion(db, org.id, parsed.data.message);
    return NextResponse.json({ reply: answer.reply, links: answer.links, askContact: answer.askContact });
  } catch (err) {
    console.error("[assistant] failed", err);
    return NextResponse.json({ error: "Sorry — something went wrong. Please try again or use the contact form." }, { status: 500 });
  }
}
