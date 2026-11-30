import { Truck } from "lucide-react";
import { getDb } from "@/lib/db";
import { requirePartner } from "@/lib/auth/session";
import { partnerVehicles } from "@/lib/services/partner";
import { listVehicleClasses } from "@/lib/services/catalog";
import { EmptyState } from "@/components/ui/primitives";
import { PortalTitle } from "@/components/portal/shell";
import { PortalCard } from "@/components/portal/open-doc";
import { CsvImportForm, PartnerVehicleForm } from "@/components/portal/partner-forms";

export const metadata = { title: "Vehicles" };

export default async function PartnerVehiclesPage() {
  const ctx = await requirePartner();
  const db = await getDb();
  const rows = await partnerVehicles(db, { orgId: ctx.orgId, fleetAccountId: ctx.fleetAccountId });
  const classes = await listVehicleClasses(db, ctx.orgId);
  const clsName = new Map(classes.map((c) => [c.id, c.name]));
  return (
    <div className="space-y-6">
      <PortalTitle title="Vehicles" description={`${rows.length} vehicle${rows.length === 1 ? "" : "s"} on your account.`} />
      {rows.length ? (
        <div className="overflow-x-auto rounded-2xl border border-border bg-surface">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b border-border bg-surface-2 text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th scope="col" className="px-4 py-2.5">Unit</th>
                <th scope="col" className="px-4 py-2.5">Vehicle</th>
                <th scope="col" className="px-4 py-2.5">Type</th>
                <th scope="col" className="px-4 py-2.5">VIN</th>
                <th scope="col" className="px-4 py-2.5">Color</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((v) => (
                <tr key={v.id}>
                  <td className="px-4 py-2.5 font-medium">{v.unitNumber ?? "—"}</td>
                  <td className="px-4 py-2.5">{[v.year, v.make, v.model].filter(Boolean).join(" ")}</td>
                  <td className="px-4 py-2.5">{v.vehicleClassId ? clsName.get(v.vehicleClassId) : <span className="text-warning">Choose at request</span>}</td>
                  <td className="px-4 py-2.5 font-mono text-xs">{v.vin ?? "—"}</td>
                  <td className="px-4 py-2.5">{v.color ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState icon={Truck} title="No vehicles yet" description="Add vehicles one at a time or import a CSV from your DMS." />
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <PortalCard title="Add a vehicle">
          <PartnerVehicleForm classes={classes.map((c) => ({ id: c.id, name: c.name }))} />
        </PortalCard>
        <PortalCard title="Import CSV">
          <CsvImportForm />
        </PortalCard>
      </div>
    </div>
  );
}
