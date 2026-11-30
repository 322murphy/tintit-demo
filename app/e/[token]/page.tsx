import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { markEstimateViewed } from "@/lib/services/estimates";
import { loadEstimateDoc, shopContact } from "@/lib/services/portal";
import { kickJobs } from "@/lib/jobs-runner";
import { formatInTz } from "@/lib/dates";
import { vehicleLabel } from "@/lib/utils";
import { FILM_TECHNOLOGY_LABELS } from "@/lib/catalog/coverage";
import { buttonClass } from "@/components/ui/button";
import { Banner, DocPage, InvalidLink, MetaGrid, Paper } from "@/components/documents/doc-shell";
import { EstimateApproval, type EstimateOptionDTO } from "@/components/documents/estimate-approval";
import { formatDuration, TIER_LABELS } from "@/components/quote/format";
import { emailConfigured } from "@/lib/integrations/email";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your estimate", robots: { index: false, follow: false } };

export default async function EstimatePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ new?: string }> }) {
  const { token } = await params;
  const sp = await searchParams;
  const db = await getDb();
  const doc = await loadEstimateDoc(db, token);
  const company = await shopContact(db, doc?.orgId);
  if (!doc) return <InvalidLink company={company} what="estimate" />;

  const est = doc.estimate;
  if (!doc.expired && !est.requiresReview) {
    await markEstimateViewed(db, doc.orgId, est.id);
    kickJobs();
  }
  const tz = doc.location?.timezone ?? company.timezone;
  const accepted = est.status === "accepted" || est.status === "converted";
  const approval = doc.approvals[0];
  const canApprove = !accepted && !doc.expired && !est.requiresReview && !["declined", "superseded"].includes(est.status) && doc.options.length > 0;
  const options: EstimateOptionDTO[] = doc.options.map((o) => {
    const meta = o.meta as { vlt?: number | null };
    return {
      id: o.id,
      name: o.name,
      isRecommended: o.isRecommended,
      tier: o.film?.tier ? TIER_LABELS[o.film.tier] : null,
      technologyLabel: o.film ? (FILM_TECHNOLOGY_LABELS[o.film.technology] ?? o.film.technology) : null,
      warrantyLabel: o.film?.warrantyLabel ?? null,
      vlt: meta.vlt ?? null,
      durationLabel: formatDuration(o.durationMin),
      items: o.items.map((i) => ({ description: i.description, totalCents: i.totalCents, kind: i.kind })),
      subtotalCents: o.subtotalCents,
      discountCents: o.discountCents,
      taxCents: o.taxCents,
      totalCents: o.totalCents,
      depositCents: o.depositCents,
    };
  });
  const policies = company.settings.policies;
  const subject = doc.vehicle ? vehicleLabel(doc.vehicle) : doc.property ? doc.property.name : est.title;

  return (
    <DocPage>
      <div className="space-y-4">
        {sp.new === "1" && canApprove ? (
          <Banner tone="brand" title="Your quote is ready">
            {emailConfigured() ? "We also emailed you a copy." : "We also saved it to your inbox when messaging is configured."} Compare the options below, then approve and pick a time — it takes about a minute.
          </Banner>
        ) : null}
        <Paper company={company} docLabel="Estimate">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-sm text-black/55">Hi {doc.customer.firstName ?? "there"},</p>
              <h1 className="mt-1 font-display text-3xl font-bold uppercase leading-none sm:text-4xl">Your tint estimate</h1>
              <p className="mt-2 text-sm text-black/60">{est.title}</p>
            </div>
            <p className="font-mono text-sm text-black/55">{est.number}</p>
          </div>
          <div className="mt-6 rounded-xl bg-black/[0.03] p-4">
            <MetaGrid
              items={[
                { label: "Date", value: formatInTz(est.sentAt ?? est.createdAt, tz, "date") },
                { label: "Valid until", value: est.validUntil ? formatInTz(est.validUntil, tz, "date") : "—" },
                { label: doc.vehicle ? "Vehicle" : "Property", value: subject },
                { label: "Studio", value: doc.location?.name ?? "—" },
              ]}
            />
          </div>

          <div className="mt-6 space-y-3">
            {accepted ? (
              <Banner
                tone="success"
                title={`Approved${est.acceptedAt ? ` on ${formatInTz(est.acceptedAt, tz, "date")}` : ""}${approval ? ` by ${approval.signerName}` : ""}`}
                action={
                  doc.job && !["delivered", "closed", "cancelled"].includes(doc.job.status) ? (
                    <Link href={`/book?estimate=${encodeURIComponent(token)}`} className={buttonClass("primary", "md")}>
                      {doc.appointment ? "View your booking" : "Choose your install time"}
                    </Link>
                  ) : null
                }
              >
                {doc.appointment ? `Your appointment is ${formatInTz(doc.appointment.startsAt, tz, "datetime")}.` : "Next step: pick a time that works for you."}
              </Banner>
            ) : est.requiresReview ? (
              <Banner tone="info" title="A specialist is finalizing your price">
                {est.reviewReason ?? "We're reviewing a few details."} We&apos;ll text you as soon as it&apos;s ready.
              </Banner>
            ) : est.status === "declined" ? (
              <Banner tone="danger" title="This estimate was declined">
                Changed your mind? Contact us and we&apos;ll prepare a fresh estimate.
              </Banner>
            ) : est.status === "superseded" ? (
              <Banner tone="warning" title="A newer version of this estimate exists">
                Contact us for the latest link.
              </Banner>
            ) : doc.expired ? (
              <Banner tone="warning" title="This estimate has expired" action={<Link href="/quote" className={buttonClass("primary", "md")}>Get an updated quote</Link>}>
                Prices and availability may have changed. Get a fresh instant quote or call {company.phone || "us"}.
              </Banner>
            ) : null}
          </div>

          <section className="mt-8" aria-labelledby="opts">
            <h2 id="opts" className="mb-4 text-xs font-bold uppercase tracking-[0.2em] text-black/45">
              {canApprove ? (options.length > 1 ? "Choose your option" : "Your option") : "Options"}
            </h2>
            {options.length ? (
              <EstimateApproval token={token} options={options} mode={canApprove ? "approve" : "readonly"} acceptedOptionId={accepted ? est.selectedOptionId : null} termsText={est.terms ?? policies.estimateTerms} cancellationText={policies.cancellationPolicy} />
            ) : (
              <p className="rounded-xl border border-dashed border-black/20 p-6 text-center text-sm text-black/55">Pricing for this estimate will appear here once our team has finished reviewing it.</p>
            )}
          </section>

          {est.notesCustomer ? (
            <section className="mt-8">
              <h2 className="text-xs font-bold uppercase tracking-[0.2em] text-black/45">Notes</h2>
              <p className="mt-2 whitespace-pre-line text-sm text-black/75">{est.notesCustomer}</p>
            </section>
          ) : null}
          <section className="mt-8 grid gap-6 border-t border-black/10 pt-6 text-xs leading-relaxed text-black/55 sm:grid-cols-2">
            {est.terms || policies.estimateTerms ? (
              <div>
                <h2 className="font-bold uppercase tracking-[0.15em] text-black/70">Terms</h2>
                <p className="mt-1.5 whitespace-pre-line">{est.terms ?? policies.estimateTerms}</p>
              </div>
            ) : null}
            {policies.cancellationPolicy ? (
              <div>
                <h2 className="font-bold uppercase tracking-[0.15em] text-black/70">Cancellation policy</h2>
                <p className="mt-1.5 whitespace-pre-line">{policies.cancellationPolicy}</p>
              </div>
            ) : null}
          </section>
          {accepted && approval ? (
            <section className="mt-6 border-t border-black/10 pt-6 text-xs text-black/55">
              <p className="font-bold uppercase tracking-[0.15em] text-black/70">Approval</p>
              <p className="mt-1">
                Signed by {approval.signerName} on {formatInTz(approval.acceptedAt, tz, "datetime")} ({approval.signatureKind === "drawn" ? "drawn signature" : "typed signature"}).
              </p>
              {approval.signatureKind === "drawn" && approval.signatureData.startsWith("data:image/png") ? (
                 
                <img src={approval.signatureData} alt={`Signature of ${approval.signerName}`} className="mt-2 h-16 w-auto" />
              ) : null}
            </section>
          ) : null}
        </Paper>
      </div>
    </DocPage>
  );
}
