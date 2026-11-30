import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { featureFlags } from "@/lib/db/schema";
import { Card, DataTable, Badge, EmptyState } from "@/components/ui/primitives";
import { ActionButton } from "@/components/settings/action-button";
import { toggleFeatureFlag } from "../actions";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Feature flags" };

export default async function FlagsSettingsPage() {
  const { ctx, section, canEdit } = await requireSection("flags");
  const db = await getDb();
  const flags = await db.select().from(featureFlags).where(eq(featureFlags.orgId, ctx.orgId)).orderBy(asc(featureFlags.key));
  return (
    <SectionHeader section={section} canEdit={canEdit}>
      <Card>
        <DataTable
          className="rounded-none border-0"
          rows={flags}
          rowKey={(f) => f.key}
          empty={<EmptyState title="No feature flags" description="Optional features appear here when available." />}
          columns={[
            { key: "k", header: "Feature", cell: (f) => <span className="font-mono text-xs">{f.key}</span> },
            { key: "d", header: "Description", cell: (f) => <span className="text-sm">{f.description ?? "—"}</span> },
            { key: "s", header: "Status", cell: (f) => (f.enabled ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>) },
            {
              key: "a",
              header: "",
              className: "text-right",
              cell: (f) =>
                canEdit ? (
                  <ActionButton action={toggleFeatureFlag} fields={{ key: f.key, enabled: f.enabled ? "false" : "true" }} variant={f.enabled ? "outline" : "primary"} confirm={f.enabled ? `Turn off “${f.key}”? Visitors lose access immediately.` : undefined}>
                    {f.enabled ? "Turn off" : "Turn on"}
                  </ActionButton>
                ) : null,
            },
          ]}
        />
      </Card>
    </SectionHeader>
  );
}
