import { Gift, Users } from "lucide-react";
import { getDb } from "@/lib/db";
import { requireCustomer } from "@/lib/auth/session";
import { customerReferrals, portalCustomer } from "@/lib/services/portal";
import { orgTimezone } from "@/lib/services/core";
import { formatInTz } from "@/lib/dates";
import { buttonClass } from "@/components/ui/button";
import { EmptyState, StatusBadge } from "@/components/ui/primitives";
import { PortalTitle } from "@/components/portal/shell";
import { PortalCard } from "@/components/portal/open-doc";
import { CopyField } from "@/components/portal/copy-field";
import { ensureReferralCode } from "../actions";

export const metadata = { title: "Refer a friend" };

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

export default async function ReferralsPage() {
  const ctx = await requireCustomer();
  const db = await getDb();
  const c = await portalCustomer(db, ctx.orgId, ctx.customerId);
  const rows = await customerReferrals(db, ctx.orgId, ctx.customerId);
  const tz = await orgTimezone(db, ctx.orgId);
  const link = c?.referralCode ? `${appUrl()}/quote?ref=${c.referralCode}` : null;
  return (
    <div className="space-y-6">
      <PortalTitle title="Refer a friend" description="Share your link — when friends get a quote with it, we'll know you sent them." />
      <div className="rounded-2xl bg-[#121214] p-6 text-white">
        <Gift className="size-7 text-[#f5c400]" aria-hidden />
        {c?.referralCode ? (
          <>
            <p className="mt-3 text-xs font-bold uppercase tracking-[0.2em] text-white/60">Your code</p>
            <p className="font-mono text-3xl font-bold tracking-widest text-[#f5c400]">{c.referralCode}</p>
            <div className="mt-4">
              <CopyField value={link!} />
            </div>
          </>
        ) : (
          <form action={ensureReferralCode} className="mt-3">
            <button type="submit" className={buttonClass("primary", "md")}>
              Create my referral link
            </button>
          </form>
        )}
      </div>
      <PortalCard title="Your referrals">
        {rows.length ? (
          <ul className="divide-y divide-border">
            {rows.map(({ r, c: friend }) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div>
                  <p className="font-semibold">{friend?.firstName ? `${friend.firstName} ${friend.lastName ? `${friend.lastName.charAt(0)}.` : ""}` : "A friend"}</p>
                  <p className="text-xs text-muted">Referred {formatInTz(r.createdAt, tz, "date")}</p>
                </div>
                <StatusBadge status={r.status === "pending" ? "pending" : r.status === "converted" ? "won" : "completed"} label={r.status === "pending" ? "Quote started" : r.status === "converted" ? "Booked" : "Rewarded"} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Users} title="No referrals yet" description="Share your link with friends and family." />
        )}
      </PortalCard>
    </div>
  );
}
