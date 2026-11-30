import Link from "next/link";
import { Building2, Home } from "lucide-react";
import { getDb } from "@/lib/db";
import { requireCustomer } from "@/lib/auth/session";
import { customerProperties } from "@/lib/services/portal";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/primitives";
import { PortalTitle } from "@/components/portal/shell";
import { PortalCard } from "@/components/portal/open-doc";
import { PropertyForm } from "@/components/portal/forms";

export const metadata = { title: "Properties" };

export default async function PropertiesPage() {
  const ctx = await requireCustomer();
  const db = await getDb();
  const rows = await customerProperties(db, ctx.orgId, ctx.customerId);
  return (
    <div className="space-y-6">
      <PortalTitle title="Properties" description="Homes and buildings for window film projects." actions={<Link href="/book?kind=consultation" className={buttonClass("primary", "sm")}>Book a consultation</Link>} />
      {rows.length ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {rows.map((p) => {
            const Icon = p.kind === "commercial" ? Building2 : Home;
            return (
              <li key={p.id} className="flex gap-3 rounded-2xl border border-border bg-surface p-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-3">
                  <Icon className="size-5" aria-hidden />
                </span>
                <div>
                  <p className="font-semibold">{p.name}</p>
                  <p className="text-xs text-muted">{[p.addressLine1, p.city, p.state, p.postalCode].filter(Boolean).join(", ") || "No address"}</p>
                  <p className="mt-1 text-xs capitalize text-faint">{p.kind}</p>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState icon={Home} title="No properties yet" description="Add your home or business to request a window film consultation." />
      )}
      <PortalCard title="Add a property">
        <PropertyForm />
      </PortalCard>
    </div>
  );
}
