import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { appointments, locations } from "@/lib/db/schema";
import { resolveToken } from "@/lib/auth/tokens";
import { getSetting } from "@/lib/settings";

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

function icsDate(d: Date) {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function esc(s: string) {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Add-to-calendar file for a booking (guest booking token). */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const db = await getDb();
  const tok = await resolveToken(db, token, "booking");
  if (!tok?.entityId) return new Response("This calendar link has expired.", { status: 404 });
  const [row] = await db
    .select({ a: appointments, l: locations })
    .from(appointments)
    .innerJoin(locations, eq(locations.id, appointments.locationId))
    .where(and(eq(appointments.id, tok.entityId), eq(appointments.orgId, tok.orgId)))
    .limit(1);
  if (!row) return new Response("Not found", { status: 404 });
  const company = await getSetting(db, tok.orgId, "company");
  const where = [row.l.name, row.l.addressLine1, row.l.city, row.l.state, row.l.postalCode].filter(Boolean).join(", ");
  const cancelled = row.a.status === "cancelled";
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${esc(company.name)}//Booking//EN`,
    "CALSCALE:GREGORIAN",
    `METHOD:${cancelled ? "CANCEL" : "PUBLISH"}`,
    "BEGIN:VEVENT",
    `UID:${row.a.id}@tintit`,
    `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(row.a.startsAt)}`,
    `DTEND:${icsDate(row.a.endsAt)}`,
    `SUMMARY:${esc(`${company.name} — ${row.a.title}`)}`,
    `LOCATION:${esc(row.a.address ?? where)}`,
    `DESCRIPTION:${esc(`Manage your booking: ${appUrl()}/b/${token}${row.l.phone ? `\nQuestions? ${row.l.phone}` : ""}`)}`,
    `STATUS:${cancelled ? "CANCELLED" : "CONFIRMED"}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return new Response(lines.join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="tint-appointment.ics"`,
      "Cache-Control": "private, no-store",
    },
  });
}
