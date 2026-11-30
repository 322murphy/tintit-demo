import type { Metadata } from "next";
import { CalendarPlus, CreditCard, MapPin, Navigation } from "lucide-react";
import { getDb } from "@/lib/db";
import { loadBookingDoc, shopContact } from "@/lib/services/portal";
import { formatInTz } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { titleCase, vehicleLabel } from "@/lib/utils";
import { buttonClass } from "@/components/ui/button";
import { Banner, DocPage, InvalidLink, MetaGrid, Paper } from "@/components/documents/doc-shell";
import { ManageBooking } from "@/components/booking/manage-booking";
import { payDepositFromBooking } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Manage booking", robots: { index: false, follow: false } };

const STATUS_COPY: Record<string, { label: string; tone: "success" | "warning" | "info" | "danger" | "brand" }> = {
  confirmed: { label: "Confirmed", tone: "success" },
  pending_deposit: { label: "On hold — deposit due", tone: "warning" },
  hold: { label: "On hold", tone: "warning" },
  checked_in: { label: "Checked in", tone: "info" },
  in_progress: { label: "In progress", tone: "info" },
  completed: { label: "Completed", tone: "success" },
  cancelled: { label: "Cancelled", tone: "danger" },
  no_show: { label: "Missed", tone: "danger" },
  expired: { label: "Hold expired", tone: "danger" },
};

export default async function ManageBookingPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const db = await getDb();
  const doc = await loadBookingDoc(db, token);
  const company = await shopContact(db, doc?.orgId);
  if (!doc) return <InvalidLink company={company} what="booking" />;

  const a = doc.appointment;
  const tz = doc.location.timezone;
  const where = a.address ?? [doc.location.addressLine1, doc.location.city, doc.location.state, doc.location.postalCode].filter(Boolean).join(", ");
  const status = STATUS_COPY[a.status] ?? { label: titleCase(a.status), tone: "info" as const };
  const hoursUntil = (a.startsAt.getTime() - Date.now()) / 3600_000;
  const upcoming = ["confirmed", "pending_deposit"].includes(a.status) && hoursUntil > 0;
  const canChange = upcoming && hoursUntil >= doc.policies.cancellationHours;
  const windowNote = !upcoming
    ? "This appointment can no longer be changed online."
    : canChange
      ? `You can reschedule or cancel online up to ${doc.policies.cancellationHours} hours before your appointment.`
      : `Online changes close ${doc.policies.cancellationHours} hours before your appointment. Please call ${doc.location.phone || company.phone || "the shop"}.`;
  const enc = encodeURIComponent(token);

  return (
    <DocPage>
      <Paper company={company} docLabel="Booking">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm text-black/55">Hi {doc.customer?.firstName ?? "there"},</p>
            <h1 className="mt-1 font-display text-3xl font-bold uppercase leading-none sm:text-4xl">{a.kind === "consultation" ? "Your consultation" : "Your appointment"}</h1>
          </div>
        </div>
        <div className="mt-5">
          <Banner tone={status.tone} title={status.label}>
            {a.status === "pending_deposit" && a.holdExpiresAt ? `We're holding this time until ${formatInTz(a.holdExpiresAt, tz, "short")}. Pay the deposit to confirm it.` : a.status === "cancelled" && a.cancelReason ? `Reason: ${a.cancelReason}` : null}
          </Banner>
        </div>
        <div className="mt-6 rounded-2xl border border-black/10 p-5">
          <p className="font-display text-2xl font-bold uppercase sm:text-3xl">{formatInTz(a.startsAt, tz, "weekday")}</p>
          <p className="text-lg">
            {formatInTz(a.startsAt, tz, "time")} – {formatInTz(a.endsAt, tz, "time")} <span className="text-sm text-black/45">({tz.replace(/_/g, " ")})</span>
          </p>
          <div className="mt-5">
            <MetaGrid
              items={[
                { label: "For", value: doc.vehicle ? vehicleLabel(doc.vehicle) : (doc.property?.name ?? a.title) },
                { label: a.kind === "consultation" ? "Where" : "Studio", value: a.kind === "consultation" ? where : doc.location.name },
                { label: "Deposit", value: doc.deposit ? (doc.depositBalanceCents > 0 ? `${formatCents(doc.depositBalanceCents)} due` : `${formatCents(doc.deposit.paidCents)} paid`) : "None" },
                { label: "Phone", value: doc.location.phone ?? company.phone ?? "—" },
              ]}
            />
          </div>
          {a.kind !== "consultation" ? (
            <p className="mt-4 flex items-start gap-1.5 text-sm text-black/60">
              <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden /> {where}
            </p>
          ) : null}
          <div className="no-print mt-5 flex flex-wrap gap-2">
            {a.status !== "cancelled" ? (
              <a href={`/api/ics/${enc}`} className={buttonClass("outline", "md")}>
                <CalendarPlus className="size-4" aria-hidden /> Add to calendar
              </a>
            ) : null}
            <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(a.kind === "consultation" ? where : `${doc.location.name} ${where}`)}`} target="_blank" rel="noopener noreferrer" className={buttonClass("outline", "md")}>
              <Navigation className="size-4" aria-hidden /> Directions
            </a>
            {doc.deposit && doc.depositBalanceCents > 0 && upcoming ? (
              <form action={payDepositFromBooking}>
                <input type="hidden" name="token" value={token} />
                <button type="submit" className={buttonClass("primary", "md")}>
                  <CreditCard className="size-4" aria-hidden /> Pay {formatCents(doc.depositBalanceCents)} deposit
                </button>
              </form>
            ) : null}
          </div>
        </div>
        <section className="no-print mt-8">
          <h2 className="mb-3 text-xs font-bold uppercase tracking-[0.2em] text-black/45">Need to make a change?</h2>
          <ManageBooking token={token} canChange={canChange} windowNote={windowNote} />
        </section>
        {doc.policies.cancellationPolicy ? <p className="mt-8 border-t border-black/10 pt-5 text-xs leading-relaxed text-black/55">{doc.policies.cancellationPolicy}</p> : null}
      </Paper>
    </DocPage>
  );
}
