import Link from "next/link";
import { Car } from "lucide-react";
import { getDb } from "@/lib/db";
import { requireCustomer } from "@/lib/auth/session";
import { customerVehicles } from "@/lib/services/portal";
import { listVehicleClasses } from "@/lib/services/catalog";
import { vehicleLabel } from "@/lib/utils";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/primitives";
import { PortalTitle } from "@/components/portal/shell";
import { PortalCard } from "@/components/portal/open-doc";
import { VehicleForm } from "@/components/portal/forms";

export const metadata = { title: "Vehicles" };

export default async function VehiclesPage() {
  const ctx = await requireCustomer();
  const db = await getDb();
  const rows = await customerVehicles(db, ctx.orgId, ctx.customerId);
  const classes = new Map((await listVehicleClasses(db, ctx.orgId)).map((c) => [c.id, c]));
  return (
    <div className="space-y-6">
      <PortalTitle title="Vehicles" description="Vehicles we've worked on or that you've added." />
      {rows.length ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {rows.map((v) => {
            const cls = v.vehicleClassId ? classes.get(v.vehicleClassId) : null;
            return (
              <li key={v.id} className="flex items-start justify-between gap-3 rounded-2xl border border-border bg-surface p-4">
                <div className="flex gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-3">
                    <Car className="size-5" aria-hidden />
                  </span>
                  <div>
                    <p className="font-semibold">{vehicleLabel(v)}</p>
                    <p className="text-xs text-muted">{[v.color, cls?.name, v.plate, v.vin ? `VIN …${v.vin.slice(-6)}` : null].filter(Boolean).join(" · ") || "—"}</p>
                  </div>
                </div>
                {cls ? (
                  <Link href={`/quote?class=${cls.key}`} className={buttonClass("outline", "xs")}>
                    Quote
                  </Link>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState icon={Car} title="No vehicles yet" description="Add a vehicle to get faster quotes next time." />
      )}
      <PortalCard title="Add a vehicle">
        <VehicleForm />
      </PortalCard>
    </div>
  );
}
