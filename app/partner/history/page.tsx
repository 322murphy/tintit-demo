import { History } from "lucide-react";
import { getDb } from "@/lib/db";
import { requirePartner } from "@/lib/auth/session";
import { partnerHistory } from "@/lib/services/partner";
import { orgTimezone } from "@/lib/services/core";
import { coverageLabel } from "@/lib/catalog/coverage";
import { formatInTz } from "@/lib/dates";
import { EmptyState } from "@/components/ui/primitives";
import { PortalTitle } from "@/components/portal/shell";

export const metadata = { title: "Installation history" };

export default async function PartnerHistoryPage() {
  const ctx = await requirePartner();
  const db = await getDb();
  const rows = await partnerHistory(db, { orgId: ctx.orgId, fleetAccountId: ctx.fleetAccountId });
  const tz = await orgTimezone(db, ctx.orgId);
  const byVehicle = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = r.v?.id ?? r.j.id;
    byVehicle.set(key, [...(byVehicle.get(key) ?? []), r]);
  }
  return (
    <div>
      <PortalTitle title="Installation history" description="Every completed install by vehicle — film, shade, date and warranty number." />
      {rows.length ? (
        <div className="space-y-4">
          {Array.from(byVehicle.values()).map((list) => {
            const v = list[0].v;
            return (
              <section key={v?.id ?? list[0].j.id} className="overflow-x-auto rounded-2xl border border-border bg-surface">
                <h2 className="border-b border-border px-4 py-3 font-semibold">
                  {v ? [v.unitNumber, [v.year, v.make, v.model].filter(Boolean).join(" ")].filter(Boolean).join(" · ") : list[0].j.title}
                  {v?.vin ? <span className="ml-2 font-mono text-xs font-normal text-muted">{v.vin}</span> : null}
                </h2>
                <table className="w-full min-w-[600px] text-sm">
                  <thead className="bg-surface-2 text-left text-xs uppercase tracking-wide text-muted">
                    <tr>
                      <th scope="col" className="px-4 py-2">Job</th>
                      <th scope="col" className="px-4 py-2">Installed</th>
                      <th scope="col" className="px-4 py-2">Film</th>
                      <th scope="col" className="px-4 py-2">VLT</th>
                      <th scope="col" className="px-4 py-2">Coverage</th>
                      <th scope="col" className="px-4 py-2">Warranty</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {list.map(({ j, f, w }) => (
                      <tr key={j.id}>
                        <td className="px-4 py-2 font-mono text-xs">{j.number}</td>
                        <td className="px-4 py-2">{j.completedAt ? formatInTz(j.completedAt, tz, "date") : "—"}</td>
                        <td className="px-4 py-2">{f?.name ?? "—"}</td>
                        <td className="px-4 py-2">{j.vlt !== null ? `${j.vlt}%` : "—"}</td>
                        <td className="px-4 py-2">{j.coverage.map(coverageLabel).join(", ") || "—"}</td>
                        <td className="px-4 py-2 font-mono text-xs">{w?.number ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            );
          })}
        </div>
      ) : (
        <EmptyState icon={History} title="No completed installs yet" description="Completed jobs and their warranty numbers will be listed here per vehicle." />
      )}
    </div>
  );
}
