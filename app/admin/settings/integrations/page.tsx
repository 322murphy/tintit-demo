import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { Card, CardBody, CardHeader, Badge, Alert } from "@/components/ui/primitives";
import { ActionButton } from "@/components/settings/action-button";
import { integrationOverview } from "@/lib/services/settings-admin";
import { formatInTz, relativeTime } from "@/lib/dates";
import { testIntegrationAction } from "../actions";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Integrations" };

export default async function IntegrationsSettingsPage() {
  const { ctx, section, canEdit } = await requireSection("integrations");
  const db = await getDb();
  const list = await integrationOverview(db, ctx.orgId);
  const tz = (await getSetting(db, ctx.orgId, "regional")).timezone;
  return (
    <SectionHeader section={section} canEdit={canEdit}>
      <Alert tone="info" className="mb-4">
        Credentials live only in server environment variables. This page shows whether each variable is present — never its value. Missing integrations stay off and record messages as “not configured”; nothing pretends to succeed.
      </Alert>
      <div className="grid gap-4 lg:grid-cols-2">
        {list.map((it) => (
          <Card key={it.key}>
            <CardHeader
              title={
                <span className="flex flex-wrap items-center gap-2">
                  {it.name}
                  {it.configured ? <Badge tone="success">Configured</Badge> : <Badge tone="warning">Not configured</Badge>}
                  {it.row?.status === "connected" ? <Badge tone="success">Last test passed</Badge> : it.row?.status === "error" ? <Badge tone="danger">Last test failed</Badge> : null}
                </span>
              }
              description={it.purpose}
              actions={
                it.testable && canEdit ? (
                  <ActionButton action={testIntegrationAction} fields={{ provider: it.key }} size="xs" pendingLabel="Testing…" showMessage>
                    Test connection
                  </ActionButton>
                ) : null
              }
            />
            <CardBody className="space-y-3 text-sm">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                <div>
                  <dt className="text-muted">Mode</dt>
                  <dd className="font-medium">{it.mode}</dd>
                </div>
                <div>
                  <dt className="text-muted">Last check</dt>
                  <dd className="font-medium" title={it.row?.lastCheckedAt ? formatInTz(it.row.lastCheckedAt, tz) : undefined}>
                    {it.row?.lastCheckedAt ? relativeTime(it.row.lastCheckedAt) : "Never"}
                  </dd>
                </div>
              </dl>
              {it.row?.lastError ? <p className="rounded-md bg-danger-bg px-2 py-1.5 text-xs text-danger">Last error: {it.row.lastError}</p> : null}
              {it.env.length ? (
                <div>
                  <p className="mb-1 text-xs font-medium text-muted">Environment variables</p>
                  <ul className="flex flex-wrap gap-1.5">
                    {it.envStatus.map((e) => (
                      <li key={e.name} className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-2 py-0.5 font-mono text-[11px]">
                        <span className={e.present ? "text-success" : "text-faint"} aria-hidden>
                          {e.present ? "●" : "○"}
                        </span>
                        {e.name}
                        <span className="sr-only">{e.present ? "set" : "missing"}</span>
                        {it.required.includes(e.name) ? <span className="text-faint">*</span> : null}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1 text-[11px] text-faint">* required to activate</p>
                </div>
              ) : (
                <p className="text-xs text-muted">No credentials needed.</p>
              )}
              {it.note ? <p className="text-xs text-muted">{it.note}</p> : null}
            </CardBody>
          </Card>
        ))}
      </div>
    </SectionHeader>
  );
}
