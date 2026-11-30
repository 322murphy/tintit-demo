import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { kickJobs } from "@/lib/jobs-runner";
import { zodFieldErrors } from "@/lib/action";
import { getPublicOrg } from "@/lib/services/core";
import { getFeatureFlags, splitName, submitInquiry } from "@/lib/services/site";
import { logAssistantHandoff, sanitizeQuestion } from "@/lib/services/public-assistant";
import { getSetting } from "@/lib/settings";

const schema = z.object({
  name: z.string().trim().min(1, "Enter your name").max(80),
  phone: z
    .string()
    .trim()
    .max(30)
    .refine((v) => v.replace(/\D/g, "").length >= 10, "Enter a 10-digit phone number"),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(200).optional().or(z.literal("")).nullable(),
  question: z.string().max(1000).optional().nullable(),
  website: z.string().max(200).optional().nullable(),
});

function ipOf(req: NextRequest) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
}

export async function POST(req: NextRequest) {
  const ip = ipOf(req);
  const limit = rateLimit(`assistant-contact:${ip}`, 5, 600);
  if (!limit.ok) return NextResponse.json({ ok: false, error: "Too many requests. Please wait a few minutes, or call us." }, { status: 429 });
  const raw = await req.text();
  if (raw.length > 4000) return NextResponse.json({ ok: false, error: "Request too large." }, { status: 413 });
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Please check the highlighted fields.", fieldErrors: zodFieldErrors(parsed.error) }, { status: 400 });
  const input = parsed.data;
  const first = splitName(input.name).firstName ?? "there";
  const reply = `Thanks, ${first}! A team member will follow up shortly. If you'd like a price right away, the instant quote takes about two minutes.`;
  if (input.website) return NextResponse.json({ ok: true, reply });

  const db = await getDb();
  const org = await getPublicOrg(db);
  const [flags, ai] = [await getFeatureFlags(db, org.id), await getSetting(db, org.id, "ai")];
  if (flags.public_assistant !== true || !ai.publicEnabled) return NextResponse.json({ ok: false, error: "The assistant is not available." }, { status: 404 });

  const question = sanitizeQuestion(input.question ?? "");
  try {
    await db.transaction(async (tx) => {
      await submitInquiry(tx, org.id, {
        name: input.name,
        phone: input.phone,
        email: input.email || null,
        topic: "other",
        message: question ? `Question from the website assistant: ${question}` : "Asked for a follow-up via the website assistant.",
        ip,
        source: "assistant",
      });
      await logAssistantHandoff(tx, org.id, question, reply);
    });
  } catch (err) {
    console.error("[assistant] contact capture failed", err);
    return NextResponse.json({ ok: false, error: "Sorry — we couldn't save that. Please call us or use the contact form." }, { status: 500 });
  }
  kickJobs();
  return NextResponse.json({ ok: true, reply });
}
