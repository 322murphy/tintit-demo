 
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { getDb } from "@/lib/db";
import { warranties, warrantyClaims } from "@/lib/db/schema";
import { requireCustomer } from "@/lib/auth/session";
import { claimTimeline } from "@/lib/services/warranty";
import { filesFor } from "@/lib/services/files";
import { orgTimezone } from "@/lib/services/core";
import { formatInTz } from "@/lib/dates";
import { titleCase } from "@/lib/utils";
import { StatusBadge } from "@/components/ui/primitives";
import { PortalCard } from "@/components/portal/open-doc";

export const metadata = { title: "Warranty claim" };

export default async function ClaimPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> }) {
  const ctx = await requireCustomer();
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const db = await getDb();
  const [claim] = await db.select().from(warrantyClaims).where(and(eq(warrantyClaims.id, id), eq(warrantyClaims.orgId, ctx.orgId), eq(warrantyClaims.customerId, ctx.customerId))).limit(1);
  if (!claim) notFound();
  const [w] = await db.select({ number: warranties.number }).from(warranties).where(eq(warranties.id, claim.warrantyId)).limit(1);
  const events = await claimTimeline(db, claim.id, true);
  const photos = await filesFor(db, ctx.orgId, "warranty_claim", claim.id, { customerVisibleOnly: true });
  const tz = await orgTimezone(db, ctx.orgId);
  return (
    <div className="space-y-6">
      <Link href="/portal/warranties" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
        <ArrowLeft className="size-4" aria-hidden /> Warranties
      </Link>
      {sp.new === "1" ? (
        <p role="status" className="flex items-start gap-2 rounded-xl bg-success-bg px-4 py-3 text-sm text-success">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> Claim submitted. We&apos;ll review it and update you here and by message.
        </p>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono text-xs text-muted">
            {claim.number} · warranty {w?.number}
          </p>
          <h1 className="font-display text-3xl font-bold uppercase leading-none">{claim.issueType}</h1>
        </div>
        <StatusBadge status={claim.status} className="text-sm" />
      </div>
      <PortalCard title="What you told us">
        <p className="whitespace-pre-line text-sm">{claim.description}</p>
        {photos.length ? (
          <ul className="mt-4 flex flex-wrap gap-3">
            {photos.map((p) => (
              <li key={p.id}>
                <a href={`/api/files/${p.id}`} target="_blank" rel="noopener noreferrer">
                  <img src={`/api/files/${p.id}`} alt={p.caption ?? "Claim photo"} className="size-28 rounded-xl border border-border object-cover" />
                </a>
              </li>
            ))}
          </ul>
        ) : null}
      </PortalCard>
      <PortalCard title="Timeline">
        {events.length ? (
          <ol className="relative space-y-5 border-l-2 border-border pl-5">
            {events.map((e) => (
              <li key={e.id} className="relative">
                <span className="absolute -left-[27px] top-1 size-3 rounded-full border-2 border-surface bg-[#121214]" aria-hidden />
                <p className="text-sm font-semibold">{titleCase(e.status)}</p>
                {e.note ? <p className="text-sm text-muted">{e.note}</p> : null}
                <p className="text-xs text-faint">{formatInTz(e.createdAt, tz, "datetime")}</p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-muted">No updates yet.</p>
        )}
      </PortalCard>
    </div>
  );
}
