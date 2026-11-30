import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCheck, CalendarPlus, MapPin, Navigation, Settings2 } from "lucide-react";
import { getDb } from "@/lib/db";
import { loadBookingDoc } from "@/lib/services/portal";
import { formatInTz } from "@/lib/dates";
import { vehicleLabel } from "@/lib/utils";
import { buttonClass } from "@/components/ui/button";
import { TrackEvent } from "@/components/documents/track-event";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "You're booked", robots: { index: false, follow: false } };

export default async function BookingConfirmedPage({ searchParams }: { searchParams: Promise<{ b?: string }> }) {
  const { b } = await searchParams;
  const db = await getDb();
  const doc = b ? await loadBookingDoc(db, b) : null;
  if (!doc) {
    return (
      <div className="theme-site mx-auto max-w-3xl bg-bg px-4 py-16 text-fg sm:px-6">
        <h1 className="font-display text-4xl font-bold uppercase">Booking link expired</h1>
        <p className="mt-3 text-muted">Check your confirmation text or email, or sign in to your customer portal to see your appointments.</p>
        <Link href="/portal/login" className={buttonClass("primary", "lg", "mt-6")}>
          Customer portal
        </Link>
      </div>
    );
  }
  const a = doc.appointment;
  const tz = doc.location.timezone;
  const where = a.address ?? [doc.location.addressLine1, doc.location.city, doc.location.state, doc.location.postalCode].filter(Boolean).join(", ");
  const subject = doc.vehicle ? vehicleLabel(doc.vehicle) : (doc.property?.name ?? a.title);
  const token = encodeURIComponent(b!);

  return (
    <div className="theme-site bg-bg text-fg">
      {a.status === "confirmed" ? <TrackEvent event="appointment_confirmed" dedupeKey={a.id} params={{ kind: a.kind }} /> : null}
      <div className="border-b border-border bg-[radial-gradient(ellipse_at_top,rgba(245,196,0,0.1),transparent_60%)]">
        <div className="mx-auto max-w-3xl px-4 py-12 text-center sm:px-6 sm:py-16">
          <span className="mx-auto grid size-16 place-items-center rounded-full bg-brand text-brand-ink">
            <CalendarCheck className="size-8" aria-hidden />
          </span>
          <h1 className="mt-5 font-display text-4xl font-bold uppercase leading-none sm:text-5xl">You&apos;re booked{doc.customer?.firstName ? `, ${doc.customer.firstName}` : ""}!</h1>
          <p className="mt-3 text-muted">We&apos;ll send a confirmation and a reminder before your appointment when messaging is configured.</p>
        </div>
      </div>
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <div className="rounded-3xl border border-border bg-surface p-6 sm:p-8">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand">{a.kind === "consultation" ? "Site consultation" : "Installation"}</p>
          <p className="mt-2 font-display text-3xl font-bold uppercase">{formatInTz(a.startsAt, tz, "weekday")}</p>
          <p className="text-lg">
            {formatInTz(a.startsAt, tz, "time")} – {formatInTz(a.endsAt, tz, "time")}
          </p>
          <dl className="mt-6 grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted">For</dt>
              <dd className="font-medium">{subject}</dd>
            </div>
            <div>
              <dt className="text-muted">{a.kind === "consultation" ? "Where" : "Studio"}</dt>
              <dd className="flex items-start gap-1.5 font-medium">
                <MapPin className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
                <span>
                  {a.kind === "consultation" ? where : `${doc.location.name} — ${where}`}
                </span>
              </dd>
            </div>
          </dl>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <a href={`/api/ics/${token}`} className={buttonClass("primary", "lg")}>
              <CalendarPlus className="size-4" aria-hidden /> Add to calendar
            </a>
            <Link href={`/b/${token}`} className={buttonClass("outline", "lg")}>
              <Settings2 className="size-4" aria-hidden /> Manage booking
            </Link>
            {a.kind !== "consultation" ? (
              <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${doc.location.name} ${where}`)}`} target="_blank" rel="noopener noreferrer" className={buttonClass("ghost", "lg")}>
                <Navigation className="size-4" aria-hidden /> Directions
              </a>
            ) : null}
          </div>
          <p className="mt-6 text-xs text-muted">Save your manage link — you can reschedule or cancel online up to {doc.policies.cancellationHours} hours before your appointment.</p>
        </div>
      </div>
    </div>
  );
}
