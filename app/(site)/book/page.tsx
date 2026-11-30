import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Building2, CalendarClock, Car, Clock, CreditCard, Home } from "lucide-react";
import { getDb } from "@/lib/db";
import { getCtx } from "@/lib/auth/session";
import { getPublicOrg } from "@/lib/services/core";
import { bookableLocations, estimateBookingContext } from "@/lib/services/quote-flow";
import { shopContact } from "@/lib/services/portal";
import { getSetting } from "@/lib/settings";
import { formatCents } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { vehicleLabel } from "@/lib/utils";
import { buttonClass } from "@/components/ui/button";
import { BookingWizard, type BookingLocation } from "@/components/booking/booking-wizard";
import { formatDuration } from "@/components/quote/format";
import { openBookingFromEstimate, payPendingDeposit } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Book an appointment", description: "Choose a time for your window tint installation or a free site consultation." };

const address = (l: { addressLine1: string | null; city: string | null; state: string | null }) => [l.addressLine1, l.city, l.state].filter(Boolean).join(", ");

function Hero({ eyebrow, title, children }: { eyebrow: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="border-b border-border bg-[radial-gradient(ellipse_at_top,rgba(245,196,0,0.08),transparent_60%)]">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
        <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-brand">{eyebrow}</p>
        <h1 className="mt-2 font-display text-4xl font-bold uppercase leading-none sm:text-5xl">{title}</h1>
        {children ? <div className="mt-3 max-w-2xl text-muted">{children}</div> : null}
      </div>
    </div>
  );
}

export default async function BookPage({ searchParams }: { searchParams: Promise<{ estimate?: string; kind?: string }> }) {
  const sp = await searchParams;
  const db = await getDb();

  if (sp.estimate) {
    const ctx = await estimateBookingContext(db, sp.estimate);
    if (ctx.kind === "not_accepted") redirect(`/e/${encodeURIComponent(sp.estimate)}`);
    if (ctx.kind === "invalid") {
      const company = await shopContact(db);
      return (
        <div className="theme-site bg-bg text-fg">
          <Hero eyebrow="Booking" title="This link has expired">
            For your security, booking links expire. Call us{company.phone ? ` at ${company.phone}` : ""} or sign in to your customer portal and we&apos;ll get you scheduled.
          </Hero>
          <div className="mx-auto flex max-w-6xl gap-3 px-4 py-8 sm:px-6">
            <Link href="/portal/login" className={buttonClass("primary", "lg")}>
              Customer portal
            </Link>
            <Link href="/quote" className={buttonClass("outline", "lg")}>
              Get a new quote
            </Link>
          </div>
        </div>
      );
    }
    const tz = ctx.location.timezone;
    const vehicle = ctx.vehicle ? vehicleLabel(ctx.vehicle) : ctx.estimate.title;
    const detail = [ctx.filmName ?? ctx.optionName, ctx.vlt !== null ? `${ctx.vlt}% shade` : null, ctx.job.coverage.length ? `${ctx.job.coverage.length} area${ctx.job.coverage.length === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ");

    if (ctx.jobStarted || ctx.existing) {
      const a = ctx.existing;
      const held = a?.status === "pending_deposit";
      return (
        <div className="theme-site bg-bg text-fg">
          <Hero eyebrow="Your booking" title={ctx.jobStarted ? "Your install is underway" : held ? "Your time is on hold" : "You're booked"}>
            {vehicle} · {detail}
          </Hero>
          <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
            {a ? (
              <div className="max-w-xl rounded-3xl border border-border bg-surface p-6">
                <div className="flex items-start gap-3">
                  <CalendarClock className="mt-1 size-6 shrink-0 text-brand" aria-hidden />
                  <div>
                    <p className="font-display text-2xl font-bold uppercase">{formatInTz(a.startsAt, tz, "weekday")}</p>
                    <p className="text-muted">
                      {formatInTz(a.startsAt, tz, "time")} · {ctx.location.name} — {address(ctx.location)}
                    </p>
                  </div>
                </div>
                {held ? (
                  <p className="mt-4 flex items-start gap-2 rounded-xl bg-brand/10 px-4 py-3 text-sm ring-1 ring-brand/30">
                    <CreditCard className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
                    Pay the {formatCents(ctx.depositDueCents)} deposit to confirm.{a.holdExpiresAt ? ` We're holding this time until ${formatInTz(a.holdExpiresAt, tz, "time")}.` : ""}
                  </p>
                ) : null}
                <div className="mt-5 flex flex-wrap gap-3">
                  {held && ctx.depositDueCents > 0 ? (
                    <form action={payPendingDeposit}>
                      <input type="hidden" name="token" value={ctx.token} />
                      <button type="submit" className={buttonClass("primary", "lg")}>
                        <CreditCard className="size-4" aria-hidden /> Pay {formatCents(ctx.depositDueCents)} deposit
                      </button>
                    </form>
                  ) : null}
                  <form action={openBookingFromEstimate}>
                    <input type="hidden" name="token" value={ctx.token} />
                    <button type="submit" className={buttonClass(held ? "outline" : "primary", "lg")}>
                      Manage booking
                    </button>
                  </form>
                </div>
              </div>
            ) : (
              <p className="text-muted">Track progress in your customer portal.</p>
            )}
          </div>
        </div>
      );
    }

    const policies = ctx.policies;
    const locations: BookingLocation[] = [{ id: ctx.location.id, name: ctx.location.name, address: address(ctx.location) }];
    return (
      <div className="theme-site bg-bg text-fg">
        <Hero eyebrow="Estimate approved" title="Choose your install time">
          {vehicle} · {detail} · {formatDuration(ctx.durationMin)} at {ctx.location.name}
        </Hero>
        <BookingWizard
          mode="estimate"
          token={ctx.token}
          locations={locations}
          summary={{ service: vehicle, detail, durationLabel: formatDuration(ctx.durationMin), depositCents: ctx.depositDueCents, holdMinutes: ctx.holdMinutes }}
          policies={{ cancellation: policies.cancellationPolicy, booking: policies.bookingTerms }}
          contact={{ signedInAs: null }}
        />
      </div>
    );
  }

  const org = await getPublicOrg(db);
  if (sp.kind === "consultation") {
    const locs = await bookableLocations(db, org.id);
    const policies = await getSetting(db, org.id, "policies");
    const session = await getCtx();
    const signedInAs = session?.kind === "customer" && session.orgId === org.id ? session.name : null;
    return (
      <div className="theme-site bg-bg text-fg">
        <Hero eyebrow="Free site consultation" title="Book a consultation">
          A specialist visits your home or business, measures your glass, shows film samples in your actual light and prepares a written proposal. No charge, no pressure.
        </Hero>
        {locs.length ? (
          <BookingWizard
            mode="consultation"
            locations={locs.map((l) => ({ id: l.id, name: l.name, address: address(l) }))}
            summary={{ service: "Site consultation", detail: "Residential or commercial window film", durationLabel: formatDuration(60), depositCents: 0, holdMinutes: 0 }}
            policies={{ cancellation: policies.cancellationPolicy, booking: policies.bookingTerms }}
            contact={{ signedInAs }}
          />
        ) : (
          <p className="mx-auto max-w-6xl px-4 py-10 text-muted sm:px-6">Online booking is paused right now. Please call us to schedule.</p>
        )}
      </div>
    );
  }

  return (
    <div className="theme-site bg-bg text-fg">
      <Hero eyebrow="Book online" title="Let's get you scheduled">
        Vehicle installs start with a 2-minute instant quote, so we reserve exactly the right amount of time and you know your price before you book.
      </Hero>
      <div className="mx-auto grid max-w-6xl gap-4 px-4 py-10 sm:px-6 md:grid-cols-2">
        <Link href="/quote?service=automotive" className="group rounded-3xl border border-border bg-surface p-7 transition-colors hover:border-brand">
          <Car className="size-9 text-brand" aria-hidden />
          <p className="mt-4 font-display text-3xl font-bold uppercase">Vehicle tint</p>
          <p className="mt-2 text-muted">Get your live price, approve it online and pick an install time — all in one flow.</p>
          <p className="mt-4 flex items-center gap-2 text-sm text-muted">
            <Clock className="size-4" aria-hidden /> About 2 minutes
          </p>
          <span className="mt-6 inline-flex items-center gap-1.5 font-semibold text-brand">
            Start my quote <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </span>
        </Link>
        <Link href="/book?kind=consultation" className="group rounded-3xl border border-border bg-surface p-7 transition-colors hover:border-brand">
          <div className="flex gap-2">
            <Home className="size-9 text-brand" aria-hidden />
            <Building2 className="size-9 text-brand" aria-hidden />
          </div>
          <p className="mt-4 font-display text-3xl font-bold uppercase">Home or business</p>
          <p className="mt-2 text-muted">Book a free on-site consultation. We measure, bring samples and send a written proposal.</p>
          <p className="mt-4 flex items-center gap-2 text-sm text-muted">
            <Clock className="size-4" aria-hidden /> About 1 hour on site
          </p>
          <span className="mt-6 inline-flex items-center gap-1.5 font-semibold text-brand">
            Pick a consultation time <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </span>
        </Link>
        <p className="text-sm text-muted md:col-span-2">
          Already approved an estimate? Open the link we sent you, or{" "}
          <Link href="/portal/login" className="font-semibold text-fg underline">
            sign in to your customer portal
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
