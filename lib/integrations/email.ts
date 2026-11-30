/** Resend adapter (REST). Replaceable: implement the same `send` signature for another provider. */

export type SendResult = { status: "sent" | "failed" | "not_configured"; providerRef?: string; error?: string; provider: string };

export function emailConfigured() {
  return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}

export async function sendEmail(input: { to: string; subject: string; html: string; text: string; replyTo?: string; tags?: Record<string, string> }): Promise<SendResult> {
  if (!emailConfigured()) return { status: "not_configured", provider: "resend" };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM,
        to: [input.to],
        subject: input.subject,
        html: input.html,
        text: input.text,
        reply_to: input.replyTo,
        tags: input.tags ? Object.entries(input.tags).map(([name, value]) => ({ name, value })) : undefined,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok) return { status: "failed", provider: "resend", error: body.message ?? `HTTP ${res.status}` };
    return { status: "sent", provider: "resend", providerRef: body.id };
  } catch (err) {
    return { status: "failed", provider: "resend", error: err instanceof Error ? err.message : String(err) };
  }
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Minimal branded HTML wrapper; plain-text body is converted with links preserved. */
export function brandedEmailHtml(opts: { companyName: string; body: string; footer?: string; primary?: string }) {
  const paragraphs = escapeHtml(opts.body)
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px;line-height:1.55">${p.replace(/\n/g, "<br>").replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#111;font-weight:600">$1</a>')}</p>`)
    .join("");
  return `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#111">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:10px;overflow:hidden">
<tr><td style="background:#0a0a0b;padding:18px 24px;color:${opts.primary ?? "#F5C400"};font-weight:800;font-size:20px;letter-spacing:.5px">${escapeHtml(opts.companyName)}</td></tr>
<tr><td style="padding:24px;font-size:15px">${paragraphs}</td></tr>
<tr><td style="padding:16px 24px;background:#fafafa;color:#666;font-size:12px">${escapeHtml(opts.footer ?? "")}</td></tr>
</table></td></tr></table></body></html>`;
}
