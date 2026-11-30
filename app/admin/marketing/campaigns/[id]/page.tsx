import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { campaigns, discounts, users } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { getSettings } from "@/lib/settings";
import { Card, CardBody, CardHeader, Alert, Badge, DataTable, StatusBadge, Stat, DefinitionList } from "@/components/ui/primitives";
import { ActionButton } from "@/components/settings/action-button";
import { toLocalInput } from "@/components/settings/format";
import { audiencePreview, campaignRecipientsList, campaignResults, quietHoursBlock } from "@/lib/services/marketing";
import { getMarketingPrefs } from "@/lib/services/settings-admin";
import { emailConfigured } from "@/lib/integrations/email";
import { smsConfigured } from "@/lib/integrations/sms";
import { formatCents } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { customerName, titleCase } from "@/lib/utils";
import { CampaignForm } from "../../campaign-form";
import { ApproveForm, ScheduleForm, TestSendForm } from "../../panels";
import { CAMPAIGN_KINDS, describeSegment, normalizeSegment } from "../../constants";
import { campaignFormData } from "../form-data";
import { cancelCampaignAction, deleteCampaignAction, revokeApprovalAction, sendNowAction } from "../../actions";

export const metadata: Metadata = { title: "Campaign" };

export default async function CampaignDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff("marketing.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [c] = await db.select().from(campaigns).where(and(eq(campaigns.id, id), eq(campaigns.orgId, ctx.orgId))).limit(1);
  if (!c) notFound();
  const s = await getSettings(db, ctx.orgId);
  const tz = s.regional.timezone;
  const prefs = await getMarketingPrefs(db, ctx.orgId);
  const seg = normalizeSegment(c.segment);
  const formData = await campaignFormData(db, ctx.orgId);
  const locName = (lid: string) => formData.locations.find((l) => l.id === lid)?.name;
  const people = async (uid: string | null) => (uid ? ((await db.select({ name: users.name }).from(users).where(eq(users.id, uid)).limit(1))[0]?.name ?? "—") : "—");
  const [creator, approver] = await Promise.all([people(c.createdBy), people(c.approvedBy)]);
  const [disc] = c.discountId ? await db.select().from(discounts).where(eq(discounts.id, c.discountId)).limit(1) : [];
  const unsent = ["draft", "approved", "scheduled"].includes(c.status);
  const audience = unsent ? await audiencePreview(db, ctx.orgId, c.channel, seg, 20) : null;
  const results = !unsent && c.status !== "cancelled" ? await campaignResults(db, c) : null;
  const recipients = results ? await campaignRecipientsList(db, c.id, 100) : [];
  const providerReady = c.channel === "email" ? emailConfigured() : smsConfigured();
  const quiet = await quietHoursBlock(db, ctx.orgId);
  const canUpdate = can(ctx, "marketing.update");

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-2 text-xs text-muted">
        <Link href="/admin/marketing" className="hover:text-fg hover:underline">
          Campaigns
        </Link>{" "}
        / {c.name}
      </nav>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">{c.name}</h2>
        <StatusBadge status={c.status} />
        <Badge tone={c.channel === "sms" ? "info" : "neutral"}>{c.channel.toUpperCase()}</Badge>
        <Badge>{CAMPAIGN_KINDS.find((k) => k.value === c.kind)?.label ?? titleCase(c.kind)}</Badge>
        <span className="ml-auto flex flex-wrap gap-2">
          {unsent && canUpdate ? (
            <ActionButton action={cancelCampaignAction} fields={{ id: c.id }} variant="ghost" confirm="Cancel this campaign? It will not be sent.">
              Cancel campaign
            </ActionButton>
          ) : null}
          {(c.status === "draft" || c.status === "cancelled") && !c.sentAt && can(ctx, "marketing.delete") ? (
            <ActionButton action={deleteCampaignAction} fields={{ id: c.id }} variant="ghost" confirm="Delete this campaign permanently?" redirectTo="/admin/marketing">
              Delete
            </ActionButton>
          ) : null}
        </span>
      </div>

      {!providerReady ? (
        <Alert tone="warning" className="mb-4">
          {c.channel === "email" ? "Email (Resend)" : "SMS (Twilio)"} is not configured. Sending will record each message as “not configured” — nothing is delivered until the provider is connected in Settings → Integrations.
        </Alert>
      ) : null}

      {results ? (
        <Card className="mb-6">
          <CardHeader title="Results" description={c.sentAt ? `Sent ${formatInTz(c.sentAt, tz)}` : undefined} />
          <CardBody className="space-y-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
              <Stat label="Recipients" value={results.total} />
              <Stat label="Delivered" value={results.totals.sent ?? 0} />
              <Stat label="Skipped (consent)" value={results.totals.skipped_consent ?? 0} />
              <Stat label="Not configured" value={results.totals.not_configured ?? 0} />
              <Stat label="Failed" value={results.totals.failed ?? 0} />
              <Stat label="Leads attributed" value={results.leads} hint={c.utmCampaign ? `utm_campaign=${c.utmCampaign}` : "No UTM"} />
              <Stat label="Unsubscribes" value={results.unsubscribes} hint="Since send" />
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              <Stat label="Converted customers" value={results.conversions} />
              <Stat label="Revenue (approx.)" value={formatCents(results.revenueCents)} />
              <Stat label="Cost" value={formatCents(c.costCents)} hint={c.costCents && results.revenueCents ? `ROI ${(((results.revenueCents - c.costCents) / c.costCents) * 100).toFixed(0)}%` : undefined} />
            </div>
            <p className="text-xs text-muted">Revenue attribution is an approximation: payments received from recipients after the send date, whether or not the campaign caused them. Leads are attributed by matching UTM campaign tags.</p>
          </CardBody>
          <DataTable
            className="rounded-none border-0 border-t"
            rows={recipients}
            rowKey={(r) => r.r.id}
            empty={<p className="px-5 py-6 text-sm text-muted">No recipients recorded.</p>}
            columns={[
              { key: "n", header: "Customer", cell: (r) => <Link href={`/admin/customers/${r.c.id}`} className="hover:underline">{customerName(r.c)}</Link> },
              { key: "to", header: "To", cell: (r) => <span className="text-xs text-muted">{c.channel === "email" ? r.c.email : r.c.phone}</span> },
              { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.r.status} /> },
              { key: "e", header: "Detail", cell: (r) => <span className="text-xs text-muted">{r.r.error ?? (r.r.sentAt ? formatInTz(r.r.sentAt, tz, "short") : "—")}</span> },
            ]}
          />
        </Card>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <CardHeader title={unsent ? "Campaign" : "Campaign content"} description={describeSegment(seg, locName)} />
          <CardBody>
            <CampaignForm campaign={{ ...c, segment: seg }} {...formData} disabled={!canUpdate} />
          </CardBody>
        </Card>
        <div className="space-y-6">
          {audience ? (
            <Card>
              <CardHeader title="Audience (saved segment)" />
              <CardBody className="space-y-2 text-sm">
                <p>
                  <strong className="tabular text-lg">{audience.eligible.toLocaleString()}</strong> eligible of {audience.matched} matched
                </p>
                <p className="text-xs text-muted">
                  Excluded for missing consent: {audience.noConsent} · missing {c.channel === "sms" ? "mobile" : "email"}: {audience.missingContact}
                </p>
                {audience.preview.length ? (
                  <ul className="max-h-56 divide-y divide-border overflow-y-auto rounded-md border border-border text-xs scroll-thin">
                    {audience.preview.map((p) => (
                      <li key={p.id} className="flex justify-between gap-2 px-2 py-1">
                        <span>{customerName(p)}</span>
                        <span className="text-muted">{c.channel === "sms" ? p.phone : p.email}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </CardBody>
            </Card>
          ) : null}

          {unsent && canUpdate ? (
            <Card>
              <CardHeader title="Test send" description="Clearly labeled TEST; never sent to customers." />
              <CardBody>
                <TestSendForm id={c.id} channel={c.channel} defaultTo={c.channel === "email" ? ctx.email : ""} />
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="Approval" />
            <CardBody className="space-y-3">
              <DefinitionList
                className="sm:grid-cols-2"
                items={[
                  { label: "Created by", value: creator },
                  { label: "Approved by", value: c.approvedAt ? `${approver} · ${formatInTz(c.approvedAt, tz, "short")}` : "Not approved" },
                  { label: "Discount", value: disc ? `${disc.code}${disc.isActive ? "" : " (inactive!)"}` : "None" },
                  { label: "UTM campaign", value: c.utmCampaign ?? "—" },
                ]}
              />
              {c.approvedAt && c.approvedBy === c.createdBy ? <p className="rounded-md bg-warning-bg px-2 py-1.5 text-xs text-warning">Approved by the same person who created it.</p> : null}
              {c.status === "draft" ? (
                can(ctx, "marketing.approve") ? (
                  <ApproveForm id={c.id} requireNote={prefs.requireApprovalNote} guidance={prefs.approvalGuidance} selfApproval={c.createdBy === ctx.userId} />
                ) : (
                  <p className="text-sm text-muted">Waiting for someone with Marketing → approve permission.</p>
                )
              ) : null}
              {["approved", "scheduled"].includes(c.status) && canUpdate ? (
                <ActionButton action={revokeApprovalAction} fields={{ id: c.id }} variant="ghost" confirm="Return this campaign to draft? It will need approval again.">
                  Return to draft
                </ActionButton>
              ) : null}
            </CardBody>
          </Card>

          {["approved", "scheduled"].includes(c.status) && canUpdate ? (
            <Card>
              <CardHeader title="Send" description={c.status === "scheduled" && c.scheduledAt ? `Scheduled for ${formatInTz(c.scheduledAt, tz)}` : "Send now or schedule for later."} />
              <CardBody className="space-y-4">
                {quiet ? <Alert tone="warning">Quiet hours ({quiet}) are in effect — sending now is blocked. Schedule it instead.</Alert> : null}
                <ActionButton
                  action={sendNowAction}
                  fields={{ id: c.id }}
                  variant="primary"
                  size="md"
                  pendingLabel="Sending…"
                  showMessage
                  confirm={`Send to ${audience?.eligible ?? 0} customers now? This cannot be undone.${providerReady ? "" : " (Provider not configured — messages will be logged, not delivered.)"}`}
                >
                  Send now to {audience?.eligible ?? 0}
                </ActionButton>
                <ScheduleForm id={c.id} defaultValue={toLocalInput(c.scheduledAt ?? new Date(Date.now() + 24 * 3600_000), tz)} />
                <p className="text-xs text-muted">Scheduled campaigns are sent by the background worker (cron tick) and wait if the time falls in quiet hours.</p>
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
