"use client";

import { useMemo, useRef, useState } from "react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Checkbox, Input, Select, Label, inputClass } from "@/components/ui/field";
import { Badge } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { saveMessageTemplate } from "@/app/admin/settings/templates/actions";

export const TEMPLATE_VARIABLES: { key: string; sample: string; help: string }[] = [
  { key: "firstName", sample: "Ashley", help: "Customer first name" },
  { key: "customerName", sample: "Ashley Turner", help: "Full name or company" },
  { key: "companyName", sample: "TINT it", help: "Your business name" },
  { key: "companyPhone", sample: "(512) 555-0148", help: "Main phone" },
  { key: "vehicle", sample: "2024 Toyota Camry", help: "Vehicle on the record" },
  { key: "estimateNumber", sample: "EST-1042", help: "Estimate number" },
  { key: "estimateUrl", sample: "https://tintit.example/e/abc123", help: "Secure estimate link" },
  { key: "estimateTotal", sample: "$489.00", help: "Estimate total" },
  { key: "appointmentTime", sample: "Dec 4, 2026, 9:00 AM", help: "Appointment date & time (location time zone)" },
  { key: "locationName", sample: "Main Studio", help: "Location name" },
  { key: "locationAddress", sample: "2400 Sample Blvd, Austin, TX", help: "Location address" },
  { key: "manageUrl", sample: "https://tintit.example/b/xyz789", help: "Reschedule / cancel link" },
  { key: "invoiceNumber", sample: "INV-1088", help: "Invoice number" },
  { key: "balanceDue", sample: "$367.00", help: "Remaining balance" },
  { key: "payUrl", sample: "https://tintit.example/i/pay456", help: "Secure payment link" },
  { key: "warrantyNumber", sample: "WTY-1031", help: "Warranty number" },
  { key: "warrantyUrl", sample: "https://tintit.example/w/war321", help: "Warranty certificate link" },
  { key: "reviewUrl", sample: "https://g.page/r/your-review-link", help: "Google review link (Settings → Company)" },
  { key: "portalUrl", sample: "https://tintit.example/portal", help: "Customer portal" },
  { key: "quoteUrl", sample: "https://tintit.example/quote", help: "Instant quote" },
  { key: "aftercare", sample: "Keep windows rolled up for 3–5 days…", help: "Aftercare text (Settings → Legal)" },
  { key: "loginUrl", sample: "https://tintit.example/portal/login?token=…", help: "Portal sign-in link" },
  { key: "code", sample: "WELCOME10", help: "Discount code (campaigns)" },
];

const SAMPLE = Object.fromEntries(TEMPLATE_VARIABLES.map((v) => [v.key, v.sample]));
const GSM = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM_EXT = "^{}\\[~]|€";

export function render(text: string, vars: Record<string, string> = SAMPLE) {
  return text.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_, k: string) => vars[k] ?? `{{${k}}}`);
}

/** Segment math for SMS: GSM-7 (160 / 153 per part) or UCS-2 (70 / 67 per part). */
export function smsSegments(text: string) {
  let units = 0;
  let unicode = false;
  for (const ch of text) {
    if (GSM.includes(ch)) units += 1;
    else if (GSM_EXT.includes(ch)) units += 2;
    else {
      unicode = true;
      break;
    }
  }
  const len = unicode ? Array.from(text).length : units;
  const single = unicode ? 70 : 160;
  const multi = unicode ? 67 : 153;
  const segments = len === 0 ? 0 : len <= single ? 1 : Math.ceil(len / multi);
  return { chars: len, segments, encoding: unicode ? "Unicode (UCS-2)" : "GSM-7", single };
}

type Template = { id: string; key: string; name: string; channel: "email" | "sms"; category: "transactional" | "marketing"; subject: string | null; body: string; isActive: boolean };

export function TemplateEditor({ template, disabled }: { template?: Template; disabled?: boolean }) {
  const [channel, setChannel] = useState<"email" | "sms">(template?.channel ?? "sms");
  const [category, setCategory] = useState<string>(template?.category ?? "transactional");
  const [subject, setSubject] = useState(template?.subject ?? "");
  const [body, setBody] = useState(template?.body ?? "");
  const ref = useRef<HTMLTextAreaElement>(null);
  const preview = useMemo(() => render(body + (channel === "sms" && category === "marketing" ? "\nReply STOP to opt out." : "")), [body, channel, category]);
  const seg = smsSegments(preview);
  const unknown = Array.from(body.matchAll(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g)).map((m) => m[1]).filter((k) => !(k in SAMPLE));
  const insert = (k: string) => {
    const el = ref.current;
    const token = `{{${k}}}`;
    if (!el) return setBody(body + token);
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const next = body.slice(0, start) + token + body.slice(end);
    setBody(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };
  return (
    <ActionForm action={saveMessageTemplate} successMessage="Saved." redirectTo={(s) => (!template && s.data?.id ? `/admin/settings/templates?id=${String(s.data.id)}` : undefined)}>
      {(state) => (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
          <fieldset disabled={disabled} className="space-y-4">
            {template ? <input type="hidden" name="id" value={template.id} /> : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Name" name="name" required defaultValue={template?.name ?? ""} error={fieldError(state, "name")} />
              <Input label="Key" name="key" defaultValue={template?.key ?? ""} hint="Automations reference this key" error={fieldError(state, "key")} />
              <Select label="Channel" name="channel" value={channel} onChange={(e) => setChannel(e.target.value as "email" | "sms")} options={[{ value: "sms", label: "SMS" }, { value: "email", label: "Email" }]} />
              <Select label="Category" name="category" value={category} onChange={(e) => setCategory(e.target.value)} options={[{ value: "transactional", label: "Transactional (service messages)" }, { value: "marketing", label: "Marketing (requires consent)" }]} />
            </div>
            {channel === "email" ? <Input label="Subject" name="subject" value={subject} onChange={(e) => setSubject(e.target.value)} error={fieldError(state, "subject")} /> : null}
            <div>
              <Label htmlFor="tpl-body" required>
                Message
              </Label>
              <textarea id="tpl-body" ref={ref} name="body" rows={channel === "sms" ? 5 : 10} value={body} onChange={(e) => setBody(e.target.value)} className={cn(inputClass, "font-mono text-[13px]")} aria-invalid={fieldError(state, "body") ? true : undefined} />
              {fieldError(state, "body") ? <p className="mt-1 text-xs font-medium text-danger">{fieldError(state, "body")}</p> : null}
              {unknown.length ? <p className="mt-1 text-xs text-warning">Unknown variable{unknown.length > 1 ? "s" : ""}: {unknown.map((u) => `{{${u}}}`).join(", ")} — will render blank.</p> : null}
              {channel === "sms" ? (
                <p className={cn("mt-1 text-xs", seg.segments > 2 ? "text-warning" : "text-muted")}>
                  {seg.chars} characters · {seg.segments} segment{seg.segments === 1 ? "" : "s"} · {seg.encoding} (preview with sample values{category === "marketing" ? ", incl. opt-out line" : ""})
                </p>
              ) : null}
            </div>
            <Checkbox name="isActive" label="Active" hint="Inactive templates are skipped by automations" defaultChecked={template?.isActive ?? true} />
            {!disabled ? <SubmitButton pendingLabel="Saving…">{template ? "Save template" : "Create template"}</SubmitButton> : null}
          </fieldset>
          <div className="space-y-4">
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Live preview</p>
              {channel === "sms" ? (
                <div className="rounded-2xl bg-surface-3 p-3">
                  <div className="ml-auto max-w-[260px] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-brand px-3 py-2 text-sm text-brand-ink">{preview || "…"}</div>
                </div>
              ) : (
                <div className="overflow-hidden rounded-lg border border-border">
                  <div className="border-b border-border bg-surface-2 px-3 py-2 text-xs">
                    <span className="text-muted">Subject:</span> <span className="font-medium">{render(subject) || "—"}</span>
                  </div>
                  <div className="whitespace-pre-wrap px-3 py-3 text-sm">{preview || "…"}</div>
                </div>
              )}
              {category === "marketing" ? <Badge tone="warning" className="mt-2">Sent only with marketing consent</Badge> : null}
            </div>
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Variables</p>
              <ul className="max-h-72 space-y-0.5 overflow-y-auto pr-1 scroll-thin">
                {TEMPLATE_VARIABLES.map((v) => (
                  <li key={v.key}>
                    <button type="button" disabled={disabled} onClick={() => insert(v.key)} className="w-full rounded px-1.5 py-1 text-left text-xs hover:bg-surface-2 disabled:opacity-50" title={`Insert {{${v.key}}}`}>
                      <span className="font-mono text-fg">{`{{${v.key}}}`}</span> <span className="text-muted">— {v.help}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-[11px] text-faint">Variables are filled when the message is sent; ones without data for that event render blank.</p>
            </div>
          </div>
        </div>
      )}
    </ActionForm>
  );
}
