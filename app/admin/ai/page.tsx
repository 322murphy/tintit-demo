import type { Metadata } from "next";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { aiLogs } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { orgTimezone } from "@/lib/services/core";
import { exampleCustomers, monthlyUsage } from "@/lib/services/ai-assistant";
import { aiProvider } from "@/lib/integrations/ai";
import { getSetting } from "@/lib/settings";
import { Card, CardBody, CardHeader, PageHeader, Alert, Badge, EmptyState } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { formatCents } from "@/lib/money";
import { relativeTime } from "@/lib/dates";
import { AssistantChat } from "./chat";

export const metadata: Metadata = { title: "AI Assistant" };

export default async function AssistantPage() {
  const ctx = await requireStaff("ai.view");
  const db = await getDb();
  const ai = await getSetting(db, ctx.orgId, "ai");
  const tz = await orgTimezone(db, ctx.orgId);

  if (!ai.internalEnabled) {
    return (
      <>
        <PageHeader title="AI Assistant" />
        <EmptyState
          title="The internal assistant is turned off"
          description="An owner or administrator can enable it in Settings. When enabled, answers come from your live data and respect each person’s permissions."
          action={can(ctx, "settings.view") ? <LinkButton href="/admin/settings" size="sm">Open settings</LinkButton> : undefined}
        />
      </>
    );
  }

  const [usage, examples, recent] = await Promise.all([
    monthlyUsage(db, ctx.orgId, tz),
    exampleCustomers(db, ctx.orgId),
    db.select().from(aiLogs).where(and(eq(aiLogs.orgId, ctx.orgId), eq(aiLogs.userId, ctx.userId), eq(aiLogs.surface, "internal"))).orderBy(desc(aiLogs.createdAt)).limit(8),
  ]);
  const provider = aiProvider();
  const overBudget = usage.costCents >= ai.monthlyBudgetCents;
  const llmLabel = !provider ? "Language model not configured — answers are deterministic" : overBudget ? "Monthly AI budget reached — deterministic answers only" : `Phrasing by ${provider}, facts from your data`;
  const suggestions = [
    "What appointments are scheduled today?",
    "Which estimates need follow-up?",
    "Which customers have outstanding balances?",
    "Which film products are running low?",
    "Which services are most profitable?",
    `Summarize customer ${examples.summary ?? "<name>"}`,
    `Draft a response to ${examples.reply ?? "<customer>"}`,
    "Propose a follow-up campaign",
    "Find scheduling gaps tomorrow",
    "Summarize this month's performance",
  ];
  const pct = ai.monthlyBudgetCents ? Math.min(100, Math.round((usage.costCents / ai.monthlyBudgetCents) * 100)) : 100;

  return (
    <>
      <PageHeader title="AI Assistant" description="Ask questions about appointments, estimates, balances, stock, profitability and customers. Read-only and permission-aware." />
      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <AssistantChat suggestions={suggestions} llmLabel={llmLabel} />
        <div className="space-y-6">
          <Card>
            <CardHeader title="This month’s usage" />
            <CardBody className="space-y-3">
              <div className="flex items-baseline justify-between">
                <span className="tabular text-2xl font-semibold">{formatCents(usage.costCents)}</span>
                <span className="text-xs text-muted">of {formatCents(ai.monthlyBudgetCents)} budget</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="AI budget used">
                <div className={overBudget ? "h-full bg-danger" : "h-full bg-brand"} style={{ width: `${pct}%` }} />
              </div>
              <dl className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <dt className="text-muted">Questions (org)</dt>
                  <dd className="tabular font-medium">{usage.questions}</dd>
                </div>
                <div>
                  <dt className="text-muted">LLM-phrased</dt>
                  <dd className="tabular font-medium">{usage.llmAnswers}</dd>
                </div>
                <div>
                  <dt className="text-muted">Tokens</dt>
                  <dd className="tabular font-medium">{usage.tokens.toLocaleString()}</dd>
                </div>
                <div>
                  <dt className="text-muted">Provider</dt>
                  <dd className="font-medium">{provider ?? <Badge>Not configured</Badge>}</dd>
                </div>
              </dl>
              {overBudget ? <Alert tone="warning">Budget reached — the assistant still answers from data, without LLM phrasing.</Alert> : null}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="How it works" />
            <CardBody className="space-y-2 text-xs leading-relaxed text-muted">
              <p>Your question is matched to a fixed set of read-only lookups. Each lookup checks your role’s permissions and location access before querying.</p>
              <p>If a language model is configured, it only rewrites the computed facts — it never sees the database and can’t run queries or take actions.</p>
              <p>Drafts and campaign ideas are suggestions for you to review; nothing is sent or created.</p>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Your recent questions" />
            <CardBody>
              {recent.length ? (
                <ul className="space-y-2 text-sm">
                  {recent.map((r) => (
                    <li key={r.id}>
                      <p className="truncate text-fg">{r.prompt}</p>
                      <p className="text-xs text-faint">
                        {r.intent ?? "help"} · {r.provider} · {relativeTime(r.createdAt)}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">No questions yet.</p>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
