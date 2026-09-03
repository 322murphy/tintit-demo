"use server";

import { getSessionUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { dashboardMetrics, exceptionItems, leadSourcePerformance } from "@/lib/reports";
import { globalSearch } from "@/lib/search";
import { getDb } from "@/lib/db";
import { invoices, leads, jobs } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { getEnv } from "@/lib/env";

export async function askBusinessAssistant(question: string) {
  const user = await getSessionUser();
  if (!user || !can(user.role, "ai.use")) {
    return { error: "You do not have permission to use the assistant." };
  }

  const q = question.toLowerCase();
  const facts: string[] = [];

  if (q.includes("contacted today") || q.includes("hasn't been contacted") || q.includes("stale")) {
    const db = await getDb();
    const rows = await db.select().from(leads).where(eq(leads.status, "new"));
    facts.push(
      rows.length
        ? `Untouched new leads: ${rows.map((l) => `${l.firstName} ${l.lastName}`).join(", ")}`
        : "No untouched new leads.",
    );
  }
  if (q.includes("running late") || q.includes("late")) {
    const db = await getDb();
    const rows = await db.select().from(jobs);
    const late = rows.filter(
      (j) => j.expectedCompletion && j.expectedCompletion < new Date() && !["completed", "cancelled", "ready"].includes(j.status),
    );
    facts.push(late.length ? `Late jobs: ${late.map((j) => j.number).join(", ")}` : "No jobs are running late.");
  }
  if (q.includes("made") || q.includes("revenue") || q.includes("this week") || q.includes("today")) {
    const metrics = await dashboardMetrics();
    facts.push(`Today revenue $${(metrics.todayRevenue / 100).toFixed(2)}. Month revenue $${(metrics.monthRevenue / 100).toFixed(2)}.`);
  }
  if (q.includes("source") || q.includes("converts")) {
    const sources = await leadSourcePerformance();
    const best = [...sources].sort((a, b) => b.booked / Math.max(b.leads, 1) - a.booked / Math.max(a.leads, 1))[0];
    facts.push(best ? `Best converting source: ${best.source} (${best.booked}/${best.leads} booked).` : "No lead source data yet.");
  }
  if (q.includes("owes") || q.includes("unpaid") || q.includes("money")) {
    const db = await getDb();
    const rows = await db.select().from(invoices);
    const unpaid = rows.filter((i) => i.balanceCents > 0 && i.status !== "void");
    facts.push(
      unpaid.length
        ? `Unpaid invoices: ${unpaid.map((i) => `${i.number} ($${(i.balanceCents / 100).toFixed(2)})`).join(", ")}`
        : "No unpaid invoices.",
    );
  }
  if (q.includes("700") || q.includes("haven't booked") || q.includes("quotes over")) {
    const db = await getDb();
    const rows = await db.select().from(leads);
    const matches = rows.filter((l) => (l.quoteAmountCents ?? 0) >= 70000 && !["booked", "completed", "checked_in", "in_progress"].includes(l.status));
    facts.push(
      matches.length
        ? `Quotes over $700 not booked: ${matches.map((l) => `${l.firstName} ${l.lastName} $${((l.quoteAmountCents ?? 0) / 100).toFixed(0)}`).join(", ")}`
        : "No high-value unbooked quotes.",
    );
  }

  const exceptions = await exceptionItems();
  if (!facts.length) {
    facts.push(`Open exceptions: ${exceptions.length}.`);
    const search = await globalSearch(question);
    if (search.length) facts.push(`Search hits: ${search.map((s) => s.title).join(", ")}`);
  }

  const env = getEnv();
  if (env.OPENAI_API_KEY) {
    const OpenAI = (await import("openai")).default;
    const openai = new OpenAI({ apiKey: env.OPENAI_API_KEY });
    const completion = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [
        {
          role: "system",
          content:
            "You are the TINT it operations assistant. Answer using only the provided facts. Never invent revenue, names, or payment status. Never execute financial or destructive actions.",
        },
        { role: "user", content: `Question: ${question}\nFacts:\n${facts.join("\n")}` },
      ],
    });
    return { answer: completion.choices[0]?.message?.content ?? facts.join("\n"), facts };
  }

  return {
    answer: facts.join("\n") || "I can answer questions about leads, jobs, revenue, unpaid invoices, and schedule problems using live data.",
    facts,
  };
}
