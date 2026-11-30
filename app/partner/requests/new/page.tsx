import { getDb } from "@/lib/db";
import { requirePartner } from "@/lib/auth/session";
import { partnerAccount, partnerVehicles } from "@/lib/services/partner";
import { listFilms, listPackages, listVehicleClasses } from "@/lib/services/catalog";
import { FILM_TECHNOLOGY_LABELS, isCoverageKey, type CoverageKey } from "@/lib/catalog/coverage";
import { PortalTitle } from "@/components/portal/shell";
import { FleetRequestForm } from "@/components/portal/partner-forms";

export const metadata = { title: "New install request" };

export default async function NewPartnerRequestPage() {
  const ctx = await requirePartner();
  const db = await getDb();
  const scope = { orgId: ctx.orgId, fleetAccountId: ctx.fleetAccountId };
  const account = await partnerAccount(db, scope);
  const vehicles = await partnerVehicles(db, scope);
  const classes = (await listVehicleClasses(db, ctx.orgId)).filter((c) => !c.requiresManualReview);
  const films = await listFilms(db, ctx.orgId, "automotive");
  const packages = (await listPackages(db, ctx.orgId)).filter((p) => p.coverageKeys.every(isCoverageKey));
  return (
    <div>
      <PortalTitle title="New install request" description={`Priced at ${account.name} account rates and billed on net ${account.paymentTermsDays} terms. The shop schedules each unit and confirms with you.`} />
      <div className="rounded-2xl border border-border bg-surface p-5 sm:p-6">
        <FleetRequestForm
          vehicles={vehicles.map((v) => ({ id: v.id, label: [v.year, v.make, v.model].filter(Boolean).join(" ") + (v.vin ? ` · …${v.vin.slice(-6)}` : ""), unit: v.unitNumber, vehicleClassId: v.vehicleClassId }))}
          classes={classes.map((c) => ({ id: c.id, name: c.name }))}
          films={films.map((f) => ({ id: f.id, name: f.name, technologyLabel: FILM_TECHNOLOGY_LABELS[f.technology] ?? f.technology, vltOptions: [...f.vltOptions].sort((a, b) => b - a) }))}
          packages={packages.map((p) => ({ id: p.id, name: p.name, coverageKeys: p.coverageKeys as CoverageKey[] }))}
          poRequired={account.poRequired}
        />
      </div>
    </div>
  );
}
