import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { getDb } from "@/lib/db";
import { requireCustomer } from "@/lib/auth/session";
import { customerAppointments } from "@/lib/services/portal";
import { formatInTz } from "@/lib/dates";
import { vehicleLabel } from "@/lib/utils";
import { buttonClass } from "@/components/ui/button";
import { EmptyState, StatusBadge } from "@/components/ui/primitives";
import { PortalTitle } from "@/components/portal/shell";
import { OpenDoc } from "@/components/portal/open-doc";

export const metadata = { title: "Appointments" };

export default async function AppointmentsPage() {
  const ctx = await requireCustomer();
  const db = await getDb();
  const rows = await customerAppointments(db, ctx.orgId, ctx.customerId);
  const now = Date.now();
  const upcoming = rows.filter((r) => r.a.endsAt.getTime() >= now && !["cancelled", "completed", "no_show"].includes(r.a.status)).reverse();
  const past = rows.filter((r) => !upcoming.includes(r));
  const Row = ({ r }: { r: (typeof rows)[number] }) => (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <p className="font-semibold">{formatInTz(r.a.startsAt, r.l.timezone, "weekday")}</p>
          <StatusBadge status={r.a.status} />
        </div>
        <p className="mt-0.5 truncate text-xs text-muted">
          {formatInTz(r.a.startsAt, r.l.timezone, "time")} · {r.l.name} · {r.v ? vehicleLabel(r.v) : r.a.title}
        </p>
      </div>
      <OpenDoc kind="booking" id={r.a.id}>
        {["confirmed", "pending_deposit"].includes(r.a.status) ? "Manage" : "Details"}
      </OpenDoc>
    </li>
  );
  return (
    <div className="space-y-8">
      <PortalTitle title="Appointments" actions={<Link href="/book" className={buttonClass("primary", "sm")}>Book</Link>} />
      <section>
        <h2 className="mb-3 text-xs font-bold uppercase tracking-[0.16em] text-muted">Upcoming</h2>
        {upcoming.length ? <ul className="space-y-3">{upcoming.map((r) => <Row key={r.a.id} r={r} />)}</ul> : <EmptyState icon={CalendarDays} title="Nothing scheduled" description="Approve an estimate or book a consultation to get on the calendar." />}
      </section>
      {past.length ? (
        <section>
          <h2 className="mb-3 text-xs font-bold uppercase tracking-[0.16em] text-muted">Past</h2>
          <ul className="space-y-3">{past.map((r) => <Row key={r.a.id} r={r} />)}</ul>
        </section>
      ) : null}
    </div>
  );
}
