import Link from "next/link";
import { Building2, Car, Home, Sparkles } from "lucide-react";
import { getDb } from "@/lib/db";
import { requireCustomer } from "@/lib/auth/session";
import { customerLeads } from "@/lib/services/portal";
import { orgTimezone } from "@/lib/services/core";
import { formatInTz } from "@/lib/dates";
import { EmptyState } from "@/components/ui/primitives";
import { PortalTitle } from "@/components/portal/shell";
import { PortalCard } from "@/components/portal/open-doc";

export const metadata = { title: "Get a quote" };

const STAGE: Record<string, string> = {
  new: "Received",
  contact_attempted: "We're reaching out",
  contacted: "In conversation",
  qualified: "In conversation",
  site_inspection: "Site visit to schedule",
  estimate_needed: "Estimate in progress",
  estimate_sent: "Estimate ready",
  follow_up: "Estimate ready",
  estimate_accepted: "Approved",
  deposit_requested: "Deposit requested",
  deposit_paid: "Deposit paid",
  scheduled: "Scheduled",
  won: "Completed",
  lost: "Closed",
  nurture: "Closed",
};

export default async function QuotesPage() {
  const ctx = await requireCustomer();
  const db = await getDb();
  const rows = await customerLeads(db, ctx.orgId, ctx.customerId);
  const tz = await orgTimezone(db, ctx.orgId);
  const options = [
    { href: "/quote?service=automotive", icon: Car, title: "Vehicle", body: "Live price in about two minutes." },
    { href: "/quote?service=residential", icon: Home, title: "Home", body: "Free in-home consultation." },
    { href: "/quote?service=commercial", icon: Building2, title: "Business", body: "On-site assessment and proposal." },
  ];
  return (
    <div className="space-y-6">
      <PortalTitle title="Get a quote" description="Start a new request — your details are filled in for you." />
      <div className="grid gap-3 sm:grid-cols-3">
        {options.map((o) => (
          <Link key={o.href} href={o.href} className="rounded-2xl border border-border bg-surface p-5 transition-colors hover:border-[#121214]">
            <o.icon className="size-7 text-[#c9a400]" aria-hidden />
            <p className="mt-3 font-display text-xl font-bold uppercase">{o.title}</p>
            <p className="text-sm text-muted">{o.body}</p>
          </Link>
        ))}
      </div>
      <PortalCard title="Your requests">
        {rows.length ? (
          <ul className="divide-y divide-border">
            {rows.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                <div>
                  <p className="font-semibold">{l.title}</p>
                  <p className="text-xs text-muted">Submitted {formatInTz(l.createdAt, tz, "date")}</p>
                </div>
                <span className="rounded-full bg-surface-3 px-2.5 py-1 text-xs font-medium">{STAGE[l.stageKey] ?? "In progress"}</span>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Sparkles} title="No requests yet" description="Start a quote above." />
        )}
      </PortalCard>
    </div>
  );
}
