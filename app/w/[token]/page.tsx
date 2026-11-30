 
import type { Metadata } from "next";
import Link from "next/link";
import QRCode from "qrcode";
import { BadgeCheck, FileWarning, ShieldCheck } from "lucide-react";
import { getDb } from "@/lib/db";
import { loadWarrantyDoc, shopContact } from "@/lib/services/portal";
import { coverageLabel } from "@/lib/catalog/coverage";
import { formatInTz } from "@/lib/dates";
import { vehicleLabel } from "@/lib/utils";
import { buttonClass } from "@/components/ui/button";
import { Banner, DocPage, InvalidLink } from "@/components/documents/doc-shell";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Warranty certificate", robots: { index: false, follow: false } };

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
const exact = { WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" } as React.CSSProperties;

function dateOnly(key: string | null) {
  if (!key) return null;
  return formatInTz(new Date(`${key}T12:00:00Z`), "UTC", "date");
}

export default async function WarrantyPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const db = await getDb();
  const doc = await loadWarrantyDoc(db, token);
  const company = await shopContact(db, doc?.orgId);
  if (!doc) return <InvalidLink company={company} what="warranty" />;

  const w = doc.warranty;
  const holder = doc.customer ? [doc.customer.firstName, doc.customer.lastName ? `${doc.customer.lastName.charAt(0)}.` : null].filter(Boolean).join(" ") || doc.customer.companyName || "Warranty holder" : "Warranty holder";
  const qr = await QRCode.toDataURL(`${appUrl()}/w/${token}`, { margin: 1, width: 220, color: { dark: "#0a0a0b", light: "#ffffff" } });
  const subject = doc.vehicle ? vehicleLabel(doc.vehicle) : (doc.property ? [doc.property.name, doc.property.city].filter(Boolean).join(", ") : "—");
  const product = [w.manufacturerName, w.productSeries].filter(Boolean).join(" — ") || doc.film?.name || "—";
  const expires = w.expiresOn ? dateOnly(w.expiresOn) : w.durationMonths ? `${w.durationMonths} months from install` : "See terms";
  const registration =
    w.manufacturerRegistrationStatus === "registered" && w.manufacturerRegistrationRef
      ? { ok: true, text: `Registered with manufacturer · Ref ${w.manufacturerRegistrationRef}` }
      : w.manufacturerRegistrationStatus === "manual_pending"
        ? { ok: false, text: "Manufacturer registration pending" }
        : { ok: false, text: "Not registered with manufacturer" };

  const fields: { label: string; value: React.ReactNode }[] = [
    { label: doc.vehicle ? "Vehicle" : "Property", value: subject },
    { label: "Film product", value: product },
    { label: "Technology", value: doc.technologyLabel ?? "—" },
    { label: "Shade (VLT)", value: w.vlt !== null ? `${w.vlt}%` : "—" },
    { label: "Installed", value: dateOnly(w.installedOn) },
    { label: "Coverage term", value: expires },
    { label: "Installed at", value: doc.location?.name ?? company.name },
    { label: "Installer", value: doc.installerFirstName ?? "—" },
  ];
  if (w.lotNumber) fields.push({ label: "Film lot", value: w.lotNumber });
  if (doc.jobNumber) fields.push({ label: "Job", value: doc.jobNumber });

  return (
    <DocPage toolbar={<Link href="/portal/warranties" className={buttonClass("primary", "sm")}>File a claim</Link>}>
      <div className="space-y-4">
        {w.status !== "active" ? (
          <Banner tone="danger" title={w.status === "void" ? "This warranty is void" : "This warranty has expired"}>
            Contact {company.name} with any questions.
          </Banner>
        ) : null}
        <article className="print-doc relative overflow-hidden rounded-2xl bg-white text-[#121214] shadow-[0_10px_40px_rgba(0,0,0,0.12)] ring-1 ring-black/5">
          <div className="m-2 rounded-xl border-[3px] border-double border-[#c9a400] sm:m-3" style={exact}>
            <header className="bg-[#0a0a0b] px-6 py-6 text-center sm:py-8" style={exact}>
              <img src={company.logoUrl} alt={company.name} className="mx-auto h-12 w-auto sm:h-16" />
              <p className="mt-4 font-display text-sm font-bold uppercase tracking-[0.4em] text-[#f5c400]">Certificate of warranty</p>
            </header>
            <div className="h-1.5 bg-[#f5c400]" style={exact} />
            <div className="px-5 py-8 sm:px-12">
              <div className="text-center">
                <p className="text-xs font-semibold uppercase tracking-[0.25em] text-black/45">This certifies that the window film installed for</p>
                <p className="mt-3 font-display text-4xl font-bold uppercase sm:text-5xl">{holder}</p>
                <p className="mt-2 text-sm text-black/60">is covered under the warranty terms below.</p>
                <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-black/5 px-4 py-1.5 font-mono text-sm">
                  <ShieldCheck className="size-4" aria-hidden /> {w.number}
                </p>
              </div>

              <dl className="mt-10 grid grid-cols-2 gap-x-8 gap-y-5 border-y border-black/10 py-8 sm:grid-cols-4">
                {fields.map((f) => (
                  <div key={f.label} className="min-w-0">
                    <dt className="text-[11px] font-semibold uppercase tracking-wider text-black/45">{f.label}</dt>
                    <dd className="mt-1 break-words font-semibold">{f.value ?? "—"}</dd>
                  </div>
                ))}
              </dl>

              {w.coverage.length ? (
                <div className="mt-6">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-black/45">Glass covered</p>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {w.coverage.map((c) => (
                      <li key={c} className="rounded-full border border-black/15 px-3 py-1 text-sm">
                        {coverageLabel(c)}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="mt-8 grid gap-8 sm:grid-cols-[1fr_auto]">
                <div className="space-y-5 text-sm leading-relaxed">
                  {w.terms ? (
                    <section>
                      <h2 className="text-[11px] font-bold uppercase tracking-[0.2em] text-black/60">Warranty terms</h2>
                      <p className="mt-1.5 whitespace-pre-line text-black/70">{w.terms}</p>
                    </section>
                  ) : null}
                  {w.exclusions ? (
                    <section>
                      <h2 className="text-[11px] font-bold uppercase tracking-[0.2em] text-black/60">Exclusions</h2>
                      <p className="mt-1.5 whitespace-pre-line text-black/70">{w.exclusions}</p>
                    </section>
                  ) : null}
                  <p className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold ${registration.ok ? "bg-green-50 text-green-800" : "bg-black/5 text-black/65"}`}>
                    {registration.ok ? <BadgeCheck className="size-4" aria-hidden /> : <FileWarning className="size-4" aria-hidden />} {registration.text}
                  </p>
                </div>
                <div className="flex flex-col items-center justify-start text-center">
                  <img src={qr} alt="QR code linking to this warranty certificate" className="size-36 rounded-lg border border-black/10 p-1" />
                  <p className="mt-2 max-w-[10rem] text-[11px] text-black/50">Scan to view this certificate or start a claim</p>
                </div>
              </div>

              <div className="mt-10 flex flex-col items-center justify-between gap-2 border-t border-black/10 pt-5 text-xs text-black/50 sm:flex-row">
                <p>
                  Issued by {company.name}
                  {company.phone ? ` · ${company.phone}` : ""}
                  {company.email ? ` · ${company.email}` : ""}
                </p>
                <p>Issued {formatInTz(w.createdAt, company.timezone, "date")}</p>
              </div>
            </div>
          </div>
        </article>
        <div className="no-print flex flex-col items-center justify-between gap-3 rounded-2xl bg-white/70 p-4 text-sm sm:flex-row">
          <p className="text-black/65">Noticed bubbling, peeling or another issue? File a claim from your customer portal — add photos and track it there.</p>
          <Link href="/portal/warranties" className={buttonClass("primary", "md")}>
            File a warranty claim
          </Link>
        </div>
      </div>
    </DocPage>
  );
}
