"use client";

import { useRef, useState, useTransition } from "react";
import { Users } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Input, Label, Select, inputClass } from "@/components/ui/field";
import { Alert } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { CUSTOMER_TYPES } from "@/lib/catalog/labels";
import { cn } from "@/lib/utils";
import { smsSegments } from "@/components/settings/template-editor";
import { CAMPAIGN_KINDS, CAMPAIGN_VARIABLES, type Segment } from "./constants";
import { previewAudienceAction, saveCampaign, saveContactList } from "./actions";

type Preview = Awaited<ReturnType<typeof previewAudienceAction>>;

export function SegmentBuilder({ value, onChange, locations, tags }: { value: Segment; onChange: (s: Segment) => void; locations: { id: string; name: string }[]; tags: string[] }) {
  const types = value.customerTypes ?? [];
  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">Customer types</legend>
        <div className="flex flex-wrap gap-2">
          {CUSTOMER_TYPES.map((t) => {
            const on = types.includes(t.value);
            return (
              <label key={t.value} className={cn("cursor-pointer rounded-full border px-2.5 py-1 text-xs", on ? "border-brand bg-brand/15 font-semibold" : "border-border-strong text-muted hover:text-fg")}>
                <input type="checkbox" name="seg_customerTypes[]" value={t.value} checked={on} onChange={(e) => onChange({ ...value, customerTypes: e.target.checked ? [...types, t.value] : types.filter((x) => x !== t.value) })} className="sr-only" />
                {t.label}
              </label>
            );
          })}
        </div>
        <p className="mt-1 text-xs text-muted">None selected = every type.</p>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <Label htmlFor="seg_tag">Tag</Label>
          <input id="seg_tag" name="seg_tag" list="seg-tags" value={value.tag ?? ""} onChange={(e) => onChange({ ...value, tag: e.target.value || undefined })} className={inputClass} placeholder="Any tag" />
          <datalist id="seg-tags">
            {tags.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </div>
        <Select label="Home location" name="seg_locationId" value={value.locationId ?? ""} onChange={(e) => onChange({ ...value, locationId: e.target.value || undefined })} placeholder="Any location" options={locations.map((l) => ({ value: l.id, label: l.name }))} />
        <Select
          label="Open leads"
          name="seg_openLeads"
          value={value.openLeads ?? ""}
          onChange={(e) => onChange({ ...value, openLeads: (e.target.value || undefined) as Segment["openLeads"] })}
          options={[{ value: "", label: "Not required" }, { value: "any", label: "Has any open lead" }, { value: "residential", label: "Open residential lead" }, { value: "commercial", label: "Open commercial lead" }]}
        />
        <Input label="Last completed job before" name="seg_lastJobBefore" type="date" value={value.lastJobBefore ?? ""} onChange={(e) => onChange({ ...value, lastJobBefore: e.target.value || undefined })} />
        <Input label="No job in the last (months)" name="seg_noJobMonths" inputMode="numeric" value={value.noJobMonths ?? ""} onChange={(e) => onChange({ ...value, noJobMonths: Number(e.target.value) || undefined })} hint="Reactivation: past customers only" />
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" name="seg_fleetOnly" checked={Boolean(value.fleetOnly)} onChange={(e) => onChange({ ...value, fleetOnly: e.target.checked || undefined })} className="size-4 accent-[var(--brand)]" />
          Fleet & dealer accounts only
        </label>
      </div>
    </div>
  );
}

export function AudiencePanel({ channel, segment }: { channel: "email" | "sms"; segment: Segment }) {
  const [data, setData] = useState<Preview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      try {
        setErr(null);
        setData(await previewAudienceAction({ channel, segment }));
      } catch {
        setErr("Could not calculate the audience.");
      }
    });
  return (
    <div className="rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">Audience preview</p>
        <Button size="xs" variant="outline" onClick={run} disabled={pending}>
          <Users className="size-3.5" aria-hidden /> {pending ? "Counting…" : data ? "Refresh" : "Preview audience"}
        </Button>
      </div>
      {err ? <p className="mt-2 text-xs text-danger">{err}</p> : null}
      {data ? (
        <div className="mt-3 space-y-2 text-sm">
          <p>
            <strong className="tabular">{data.eligible}</strong> will receive this {channel === "sms" ? "text" : "email"} · {data.matched} match the filters
          </p>
          <p className="text-xs text-muted">
            Excluded: {data.noConsent} without marketing {channel} consent · {data.missingContact} without {channel === "sms" ? "a mobile number" : "an email address"}
          </p>
          {data.preview.length ? (
            <ul className="max-h-48 divide-y divide-border overflow-y-auto rounded-md border border-border text-xs scroll-thin">
              {data.preview.map((p) => (
                <li key={p.id} className="flex justify-between gap-2 px-2 py-1">
                  <span>{p.name}</span>
                  <span className="text-muted">{p.contact}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted">Nobody eligible yet.</p>
          )}
          {data.eligible > data.preview.length ? <p className="text-xs text-faint">Showing the first {data.preview.length}.</p> : null}
        </div>
      ) : (
        <p className="mt-2 text-xs text-muted">Counts use consent rules: email needs marketing email opt-in and no unsubscribe; SMS needs express marketing SMS consent and no STOP.</p>
      )}
    </div>
  );
}

type Campaign = { id: string; name: string; channel: "email" | "sms"; kind: string; subject: string | null; body: string; discountId: string | null; utmCampaign: string | null; costCents: number; segment: Segment; status: string };

export function CampaignForm({ campaign, initialSegment, locations, tags, discountOptions, disabled }: { campaign?: Campaign; initialSegment?: Segment; locations: { id: string; name: string }[]; tags: string[]; discountOptions: { id: string; code: string; active: boolean }[]; disabled?: boolean }) {
  const [channel, setChannel] = useState<"email" | "sms">(campaign?.channel ?? "email");
  const [segment, setSegment] = useState<Segment>(campaign?.segment ?? initialSegment ?? {});
  const [body, setBody] = useState(campaign?.body ?? "Hi {{firstName}},\n\n");
  const ref = useRef<HTMLTextAreaElement>(null);
  const locked = campaign ? ["sending", "sent", "cancelled"].includes(campaign.status) : false;
  const seg = smsSegments(`${body}\nReply STOP to opt out.`);
  const insert = (k: string) => {
    const el = ref.current;
    const token = `{{${k}}}`;
    const start = el?.selectionStart ?? body.length;
    const end = el?.selectionEnd ?? body.length;
    setBody(body.slice(0, start) + token + body.slice(end));
  };
  return (
    <ActionForm action={saveCampaign} successMessage="Saved." redirectTo={(s) => (!campaign && s.data?.id ? `/admin/marketing/campaigns/${String(s.data.id)}` : undefined)}>
      {(state) => (
        <fieldset disabled={disabled} className="space-y-6">
          {campaign ? <input type="hidden" name="id" value={campaign.id} /> : null}
          {campaign && campaign.status !== "draft" && !locked ? <Alert tone="warning">This campaign is {campaign.status}. Saving changes returns it to draft and it must be approved again.</Alert> : null}
          {locked && campaign ? (
            <>
              <Alert tone="info">Sent campaigns can&apos;t be changed. You can still record the campaign cost for ROI reporting.</Alert>
              <input type="hidden" name="name" value={campaign.name} />
              <input type="hidden" name="channel" value={campaign.channel} />
              <input type="hidden" name="body" value={campaign.body} />
              <input type="hidden" name="subject" value={campaign.subject ?? ""} />
            </>
          ) : null}
          <fieldset disabled={locked} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <Input label="Campaign name" name="name" required defaultValue={campaign?.name ?? ""} error={fieldError(state, "name")} wrapperClassName="sm:col-span-2" />
              <Select label="Kind" name="kind" defaultValue={campaign?.kind ?? "promotional"} options={CAMPAIGN_KINDS} />
              <Select label="Channel" name="channel" value={channel} onChange={(e) => setChannel(e.target.value as "email" | "sms")} options={[{ value: "email", label: "Email" }, { value: "sms", label: "SMS" }]} />
              <Select label="Discount code" name="discountId" defaultValue={campaign?.discountId ?? ""} placeholder="None" options={discountOptions.map((d) => ({ value: d.id, label: `${d.code}${d.active ? "" : " (inactive)"}` }))} hint="Available as {{code}}" error={fieldError(state, "discountId")} />
              <Input label="UTM campaign" name="utmCampaign" defaultValue={campaign?.utmCampaign ?? ""} hint="Added to quote/book links; leads with this tag are attributed" />
            </div>
            <div>
              <p className="mb-2 text-sm font-semibold">Audience</p>
              <SegmentBuilder value={segment} onChange={setSegment} locations={locations} tags={tags} />
              <div className="mt-3">
                <AudiencePanel channel={channel} segment={segment} />
              </div>
            </div>
            <div className="space-y-3">
              {channel === "email" ? <Input label="Subject" name="subject" required defaultValue={campaign?.subject ?? ""} error={fieldError(state, "subject")} /> : null}
              <div>
                <Label htmlFor="campaign-body" required>
                  Message
                </Label>
                <textarea id="campaign-body" ref={ref} name="body" rows={channel === "sms" ? 5 : 10} value={body} onChange={(e) => setBody(e.target.value)} className={cn(inputClass, "font-mono text-[13px]")} aria-invalid={fieldError(state, "body") ? true : undefined} />
                {fieldError(state, "body") ? <p className="mt-1 text-xs font-medium text-danger">{fieldError(state, "body")}</p> : null}
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  <span className="text-xs text-muted">Insert:</span>
                  {CAMPAIGN_VARIABLES.map((v) => (
                    <button key={v} type="button" onClick={() => insert(v)} className="rounded bg-surface-3 px-1.5 py-0.5 font-mono text-[11px] hover:bg-border">{`{{${v}}}`}</button>
                  ))}
                </div>
                {channel === "sms" ? (
                  <p className={cn("mt-1 text-xs", seg.segments > 2 ? "text-warning" : "text-muted")}>
                    ~{seg.chars} characters incl. opt-out line · {seg.segments} segment{seg.segments === 1 ? "" : "s"} per recipient · {seg.encoding}
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-muted">The email footer always names the business and explains how to unsubscribe.</p>
                )}
              </div>
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-3">
            <Input label="Campaign cost ($)" name="cost" inputMode="decimal" defaultValue={campaign ? (campaign.costCents / 100).toFixed(2) : "0.00"} hint="Provider charges, design, ad spend — for ROI" error={fieldError(state, "cost")} />
          </div>
          {!disabled ? <SubmitButton pendingLabel="Saving…">{campaign ? (locked ? "Save cost" : "Save campaign") : "Create campaign"}</SubmitButton> : null}
          {campaign && !locked && !disabled ? <SaveAsList segment={segment} /> : null}
        </fieldset>
      )}
    </ActionForm>
  );
}

function SaveAsList({ segment }: { segment: Segment }) {
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-end gap-2 border-t border-border pt-4">
      <Input label="Save this audience as a contact list" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Past SUV customers" wrapperClassName="min-w-[240px] flex-1" />
      <Button
        variant="outline"
        size="md"
        disabled={!name.trim() || pending}
        onClick={() =>
          start(async () => {
            const fd = new FormData();
            fd.set("name", name);
            for (const t of segment.customerTypes ?? []) fd.append("seg_customerTypes[]", t);
            if (segment.tag) fd.set("seg_tag", segment.tag);
            if (segment.locationId) fd.set("seg_locationId", segment.locationId);
            if (segment.lastJobBefore) fd.set("seg_lastJobBefore", segment.lastJobBefore);
            if (segment.noJobMonths) fd.set("seg_noJobMonths", String(segment.noJobMonths));
            if (segment.fleetOnly) fd.set("seg_fleetOnly", "on");
            if (segment.openLeads) fd.set("seg_openLeads", segment.openLeads);
            const r = await saveContactList({ ok: false }, fd);
            setMsg(r.ok ? (r.message ?? "Saved.") : (r.error ?? "Could not save."));
            if (r.ok) setName("");
          })
        }
      >
        Save list
      </Button>
      {msg ? <p className="w-full text-xs text-muted">{msg}</p> : null}
    </div>
  );
}
