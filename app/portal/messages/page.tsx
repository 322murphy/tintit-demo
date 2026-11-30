import { MessageSquare } from "lucide-react";
import { getDb } from "@/lib/db";
import { requireCustomer } from "@/lib/auth/session";
import { customerThread } from "@/lib/services/portal";
import { orgTimezone } from "@/lib/services/core";
import { formatInTz } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { PortalTitle } from "@/components/portal/shell";
import { MessageForm } from "@/components/portal/forms";

export const metadata = { title: "Messages" };

const CHANNEL: Record<string, string> = { sms: "Text", email: "Email", web: "Website", portal: "Portal", call: "Call" };

export default async function MessagesPage() {
  const ctx = await requireCustomer();
  const db = await getDb();
  const rows = await customerThread(db, ctx.orgId, ctx.customerId);
  const tz = await orgTimezone(db, ctx.orgId);
  return (
    <div>
      <PortalTitle title="Messages" description="Questions about your vehicle, booking or invoice? We usually reply within business hours." />
      <div className="rounded-2xl border border-border bg-surface">
        <div className="max-h-[60vh] space-y-3 overflow-y-auto p-4 sm:p-5" aria-live="polite">
          {rows.length ? (
            rows.map(({ m }) => {
              const mine = m.direction === "inbound";
              return (
                <div key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
                  <div className={cn("max-w-[85%] rounded-2xl px-4 py-2.5 text-sm sm:max-w-[70%]", mine ? "rounded-br-md bg-[#121214] text-white" : "rounded-bl-md bg-surface-3")}>
                    {m.subject && !mine ? <p className="mb-1 text-xs font-semibold opacity-80">{m.subject}</p> : null}
                    <p className="whitespace-pre-line break-words">{m.body}</p>
                    <p className={cn("mt-1 text-[11px]", mine ? "text-white/55" : "text-muted")}>
                      {CHANNEL[m.channel] ?? m.channel} · {formatInTz(m.createdAt, tz, "short")}
                      {!mine && ["not_configured", "test_mode", "failed", "blocked_consent"].includes(m.status) ? " · not delivered externally" : ""}
                    </p>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="flex flex-col items-center py-10 text-center text-sm text-muted">
              <MessageSquare className="mb-2 size-8 text-faint" aria-hidden />
              No messages yet. Say hello!
            </div>
          )}
        </div>
        <div className="border-t border-border p-4">
          <MessageForm />
        </div>
      </div>
    </div>
  );
}
