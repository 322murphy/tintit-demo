import Link from "next/link";
import { ChevronRight, ShieldCheck } from "lucide-react";
import { getDb } from "@/lib/db";
import { requireCustomer } from "@/lib/auth/session";
import { customerWarranties } from "@/lib/services/portal";
import { orgTimezone } from "@/lib/services/core";
import { formatInTz } from "@/lib/dates";
import { vehicleLabel } from "@/lib/utils";
import { EmptyState, StatusBadge } from "@/components/ui/primitives";
import { PortalTitle } from "@/components/portal/shell";
import { OpenDoc, PortalCard } from "@/components/portal/open-doc";
import { ClaimForm } from "@/components/portal/forms";

export const metadata = { title: "Warranties" };

const dateOnly = (k: string) => formatInTz(new Date(`${k}T12:00:00Z`), "UTC", "date");

export default async function WarrantiesPage() {
  const ctx = await requireCustomer();
  const db = await getDb();
  const { warranties, claims } = await customerWarranties(db, ctx.orgId, ctx.customerId);
  const tz = await orgTimezone(db, ctx.orgId);
  const label = (r: (typeof warranties)[number]) => `${r.v ? vehicleLabel(r.v) : (r.p?.name ?? "Installation")} — ${r.w.number}`;
  const active = warranties.filter((r) => r.w.status === "active");
  return (
    <div className="space-y-6">
      <PortalTitle title="Warranties" description="Your digital certificates and any claims." />
      {warranties.length ? (
        <ul className="space-y-3">
          {warranties.map((r) => (
            <li key={r.w.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4">
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#121214]">
                  <ShieldCheck className="size-5 text-[#f5c400]" aria-hidden />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="truncate font-semibold">{r.v ? vehicleLabel(r.v) : (r.p?.name ?? "Installation")}</p>
                    <StatusBadge status={r.w.status} />
                  </div>
                  <p className="text-xs text-muted">
                    {r.w.number} · {r.w.productSeries ?? r.w.filmType ?? "Window film"} · installed {dateOnly(r.w.installedOn)}
                    {r.w.expiresOn ? ` · through ${dateOnly(r.w.expiresOn)}` : ""}
                  </p>
                </div>
              </div>
              <OpenDoc kind="warranty" id={r.w.id}>
                Certificate
              </OpenDoc>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={ShieldCheck} title="No warranties yet" description="Your certificate appears here after your installation is complete." />
      )}

      {claims.length ? (
        <PortalCard title="Your claims">
          <ul className="divide-y divide-border">
            {claims.map((c) => (
              <li key={c.id}>
                <Link href={`/portal/warranties/claims/${c.id}`} className="flex items-center justify-between gap-3 py-3 hover:underline">
                  <span>
                    <span className="block font-semibold">
                      {c.number} · {c.issueType}
                    </span>
                    <span className="text-xs text-muted">Submitted {formatInTz(c.createdAt, tz, "date")}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <StatusBadge status={c.status} />
                    <ChevronRight className="size-4 text-muted" aria-hidden />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </PortalCard>
      ) : null}

      {active.length ? (
        <PortalCard title="File a warranty claim">
          <ClaimForm warranties={active.map((r) => ({ id: r.w.id, label: label(r) }))} />
        </PortalCard>
      ) : null}
    </div>
  );
}
