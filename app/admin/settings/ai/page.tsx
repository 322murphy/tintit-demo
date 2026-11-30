import type { Metadata } from "next";
import { and, eq, gte, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { aiLogs } from "@/lib/db/schema";
import { getSetting } from "@/lib/settings";
import { aiProvider } from "@/lib/integrations/ai";
import { Card, CardBody, CardHeader, Badge, Stat } from "@/components/ui/primitives";
import { AiForm } from "@/components/settings/general-forms";
import { formatCents } from "@/lib/money";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "AI assistant" };

export default async function AiSettingsPage() {
  const { ctx, section, canEdit } = await requireSection("ai");
  const db = await getDb();
  const ai = await getSetting(db, ctx.orgId, "ai");
  const provider = aiProvider();
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const [usage] = await db
    .select({ n: sql<number>`count(*)::int`, cost: sql<number>`coalesce(sum(${aiLogs.costCents}), 0)::int` })
    .from(aiLogs)
    .where(and(eq(aiLogs.orgId, ctx.orgId), gte(aiLogs.createdAt, monthStart)));
  return (
    <SectionHeader section={section} canEdit={canEdit}>
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Provider" value={provider ? (provider === "openai" ? "OpenAI" : "Anthropic") : "Rules only"} hint={provider ? "Phrasing only — facts come from your data" : "No API key configured"} />
        <Stat label="Answers this month" value={usage?.n ?? 0} />
        <Stat label="Spend this month" value={formatCents(usage?.cost ?? 0)} hint={`Budget ${formatCents(ai.monthlyBudgetCents)}`} />
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <Card>
          <CardBody>
            <fieldset disabled={!canEdit}>
              <AiForm ai={ai} />
            </fieldset>
          </CardBody>
        </Card>
        <Card className="self-start">
          <CardHeader title="Provider status" />
          <CardBody className="space-y-2 text-sm">
            <p>{provider ? <Badge tone="success">{provider === "openai" ? "OpenAI" : "Anthropic"} active</Badge> : <Badge tone="warning">Not configured</Badge>}</p>
            <p className="text-xs text-muted">Set OPENAI_API_KEY or ANTHROPIC_API_KEY (and optionally AI_PROVIDER) in the server environment. Keys are never shown here.</p>
            <p className="text-xs text-muted">The model never receives database access. It only rewrites answers produced by permission-checked functions and is told not to add facts, prices, specs or legal claims.</p>
          </CardBody>
        </Card>
      </div>
    </SectionHeader>
  );
}
