import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { estimates } from "@/lib/db/schema";
import { requireStaff, canAccessLocation } from "@/lib/auth/session";
import { getEstimateFull } from "@/lib/services/estimates";
import { getSetting } from "@/lib/settings";
import { orgTimezone } from "@/lib/services/core";
import { EstimateOptionCard } from "@/components/crm/estimate-document";
import { formatInTz } from "@/lib/dates";
import { customerName, formatPhone, vehicleLabel } from "@/lib/utils";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "Print estimate" };

const LIGHT_VARS = {
  "--bg": "#ffffff",
  "--surface": "#ffffff",
  "--surface-2": "#f4f4f2",
  "--surface-3": "#e8e8e4",
  "--border": "#e3e3de",
  "--border-strong": "#cfcfc8",
  "--text": "#121214",
  "--text-muted": "#5f5f66",
  "--text-faint": "#8b8b93",
  "--success": "#15803d",
  "--success-bg": "#dcfce7",
} as React.CSSProperties;

const PRINT_CSS = `
@media print {
  #admin-root aside, #admin-root header, #admin-root [role="note"], #admin-root button[aria-label="Open navigation"] { display: none !important; }
  #admin-root, #admin-root main { background: #fff !important; }
  #admin-root main { max-width: none !important; padding: 0 !important; }
}`;

export default async function PrintEstimatePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ v?: string }> }) {
  const ctx = await requireStaff("estimates.view");
  const { id } = await params;
  const { v } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const db = await getDb();
  const [row] = await db.select().from(estimates).where(and(eq(estimates.id, id), eq(estimates.orgId, ctx.orgId))).limit(1);
  if (!row || !canAccessLocation(ctx, row.locationId)) notFound();
  const version = v && /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= row.currentVersion ? Number(v) : undefined;
  const full = await getEstimateFull(db, ctx.orgId, id, version);
  const { estimate: e, customer, vehicle, property, location } = full;
  const company = await getSetting(db, ctx.orgId, "company");
  const TZ = location?.timezone ?? (await orgTimezone(db, ctx.orgId));
  const approval = full.approvals.find((a) => a.version === full.version);
  const addr = customer.billingAddress;

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: PRINT_CSS }} />
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link href={`/admin/estimates/${e.id}`} className="text-sm text-muted hover:text-fg">
          ← Back to {e.number}
        </Link>
        <PrintButton />
      </div>
      <article className="print-doc mx-auto max-w-4xl rounded-xl border border-neutral-200 bg-white p-6 text-neutral-900 shadow-sm sm:p-10" style={LIGHT_VARS}>
        <header className="flex flex-wrap items-start justify-between gap-6 border-b border-neutral-200 pb-6">
          <div>
            <span className="inline-block rounded-md bg-[#0a0a0b] px-3 py-2">
              <img src="/brand/tint-it-logo.png" alt={company.name} className="h-8 w-auto" />
            </span>
            <p className="mt-3 text-sm font-semibold">{company.name}</p>
            {location ? (
              <p className="text-xs text-neutral-600">
                {[location.addressLine1, location.city, location.state, location.postalCode].filter(Boolean).join(", ")}
              </p>
            ) : null}
            <p className="text-xs text-neutral-600">{[location?.phone ?? company.phone, location?.email ?? company.email].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="text-right">
            <p className="text-2xl font-bold tracking-tight">{e.kind === "architectural" ? "Proposal" : "Estimate"}</p>
            <p className="font-mono text-sm">{e.number}</p>
            <p className="mt-2 text-xs text-neutral-600">Version {full.version}</p>
            <p className="text-xs text-neutral-600">Issued {formatInTz(e.sentAt ?? e.createdAt, TZ, "date")}</p>
            {e.validUntil ? <p className="text-xs text-neutral-600">Valid until {formatInTz(e.validUntil, TZ, "date")}</p> : null}
          </div>
        </header>

        <section className="grid gap-6 border-b border-neutral-200 py-6 sm:grid-cols-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Prepared for</p>
            <p className="mt-1 font-semibold">{customerName(customer)}</p>
            {addr.line1 ? <p className="text-sm">{[addr.line1, addr.city, addr.state, addr.postalCode].filter(Boolean).join(", ")}</p> : null}
            <p className="text-sm text-neutral-600">{[customer.email, formatPhone(customer.phone)].filter(Boolean).join(" · ")}</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">{vehicle ? "Vehicle" : property ? "Property" : "Project"}</p>
            <p className="mt-1 font-semibold">{vehicle ? vehicleLabel(vehicle) : property ? property.name : e.title}</p>
            {vehicle ? <p className="text-sm text-neutral-600">{[vehicle.color, vehicle.vin ? `VIN ${vehicle.vin}` : null, vehicle.plate ? `Plate ${vehicle.plate}` : null].filter(Boolean).join(" · ")}</p> : null}
            {property ? <p className="text-sm text-neutral-600">{[property.addressLine1, property.city, property.state].filter(Boolean).join(", ")}</p> : null}
          </div>
        </section>

        <section className="space-y-4 py-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">{full.options.length > 1 ? "Your options" : "Scope & pricing"}</h2>
          {full.options.map((o) => (
            <EstimateOptionCard key={o.id} o={o} showCosts={false} print />
          ))}
        </section>

        {e.notesCustomer ? (
          <section className="border-t border-neutral-200 py-4">
            <h2 className="text-sm font-semibold">Notes</h2>
            <p className="mt-1 whitespace-pre-wrap text-sm">{e.notesCustomer}</p>
          </section>
        ) : null}
        {e.terms ? (
          <section className="border-t border-neutral-200 py-4">
            <h2 className="text-sm font-semibold">Terms</h2>
            <p className="mt-1 whitespace-pre-wrap text-xs text-neutral-600">{e.terms}</p>
          </section>
        ) : null}

        <section className="mt-4 grid gap-8 border-t border-neutral-200 pt-6 sm:grid-cols-2">
          {approval ? (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Accepted</p>
              <p className="mt-2 font-serif text-xl italic">{approval.signatureKind === "typed" ? approval.signatureData : approval.signerName}</p>
              <p className="text-xs text-neutral-600">
                {approval.signerName} · {formatInTz(approval.acceptedAt, TZ)} · {full.options.find((o) => o.id === approval.optionId)?.name ?? ""}
              </p>
            </div>
          ) : (
            <>
              <div>
                <div className="h-10 border-b border-neutral-400" />
                <p className="mt-1 text-xs text-neutral-600">Customer signature · option chosen</p>
              </div>
              <div>
                <div className="h-10 border-b border-neutral-400" />
                <p className="mt-1 text-xs text-neutral-600">Date</p>
              </div>
            </>
          )}
        </section>
        <p className="mt-8 text-center text-[11px] text-neutral-500">
          Approve online anytime from the link in your email or text. Questions? {company.phone || company.email}
        </p>
      </article>
    </>
  );
}
