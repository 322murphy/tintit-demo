import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { requireStaff, can } from "@/lib/auth/session";
import { activeLocationId } from "@/lib/auth/location";
import { getLocations } from "@/lib/services/core";
import { baysAt, calendarAppointments, closuresBetween, techniciansAt, waitlistFor } from "@/lib/services/calendar";
import { Alert, Card, CardBody, CardHeader, EmptyState, PageHeader, strParam, withParams } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { addDaysToKey, startOfZonedDay, weekdayOfKey, zonedDateKey, zonedParts } from "@/lib/dates";
import { customerName, cn } from "@/lib/utils";
import { CalendarBoard, type BoardAppointment, type BoardDay } from "./calendar-board";
import { WaitlistPanel } from "./waitlist-panel";

export const metadata: Metadata = { title: "Calendar" };

const VIEWS = ["day", "week", "month", "resource"] as const;
type View = (typeof VIEWS)[number];

function toMinutes(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function dayLabel(key: string, style: "long" | "short") {
  const [y, m, d] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", style === "long" ? { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" } : { weekday: "short", month: "numeric", day: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}

function addMonthsKey(key: string, n: number) {
  const [y, m] = key.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + n, 1));
  return dt.toISOString().slice(0, 10);
}

export default async function CalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff("calendar.view");
  const params = await searchParams;
  const db = await getDb();
  const allowed = await getLocations(db, ctx.orgId, { activeOnly: true, ids: ctx.locationIds });
  if (!allowed.length) {
    return (
      <>
        <PageHeader title="Calendar" />
        <EmptyState title="No locations available" description="You are not assigned to an active location. Ask an administrator to add you to one." />
      </>
    );
  }
  const active = await activeLocationId(ctx);
  const loc = allowed.find((l) => l.id === strParam(params.loc)) ?? allowed.find((l) => l.id === active) ?? allowed[0];
  const tz = loc.timezone;
  const today = zonedDateKey(new Date(), tz);
  const dateParam = strParam(params.date);
  const date = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : today;
  const view: View = (VIEWS as readonly string[]).includes(String(params.view)) ? (params.view as View) : "week";
  const resource = params.res === "tech" ? "tech" : "bay";

  let fromKey = date;
  let toKey = addDaysToKey(date, 1);
  if (view === "week") {
    fromKey = addDaysToKey(date, -((weekdayOfKey(date) + 6) % 7));
    toKey = addDaysToKey(fromKey, 7);
  } else if (view === "month") {
    const first = `${date.slice(0, 7)}-01`;
    fromKey = addDaysToKey(first, -((weekdayOfKey(first) + 6) % 7));
    const nextFirst = addMonthsKey(first, 1);
    const weeks = Math.ceil(((Date.parse(nextFirst) - Date.parse(fromKey)) / 86400_000) / 7);
    toKey = addDaysToKey(fromKey, weeks * 7);
  }
  const from = startOfZonedDay(fromKey, tz);
  const to = startOfZonedDay(toKey, tz);

  const [appts, bays, techs, closed, waitlist] = await Promise.all([
    calendarAppointments(db, ctx.orgId, loc.id, from, to),
    baysAt(db, ctx.orgId, loc.id),
    techniciansAt(db, ctx.orgId, loc.id),
    closuresBetween(db, ctx.orgId, loc.id, fromKey, toKey),
    waitlistFor(db, ctx.orgId, loc.id),
  ]);

  const days: BoardDay[] = [];
  for (let k = fromKey; k < toKey; k = addDaysToKey(k, 1)) {
    const h = loc.hours[String(weekdayOfKey(k))];
    const closure = closed.find((c) => c.date === k);
    days.push({ key: k, label: dayLabel(k, "long"), short: dayLabel(k, "short"), open: h ? toMinutes(h.open) : null, close: h ? toMinutes(h.close) : null, closure: closure?.reason ?? null });
  }

  const boardAppts: BoardAppointment[] = appts.map((a) => {
    const s = zonedParts(new Date(a.startsAt), tz);
    const e = zonedParts(new Date(a.endsAt), tz);
    const dateKey = zonedDateKey(new Date(a.startsAt), tz);
    const sameDay = zonedDateKey(new Date(a.endsAt), tz) === dateKey;
    return { ...a, dateKey, startMin: s.hour * 60 + s.minute, endMin: sameDay ? e.hour * 60 + e.minute : 24 * 60 };
  });

  const gridDays = view === "week" ? days : days.filter((d) => d.key === date);
  const opens = gridDays.map((d) => d.open).filter((v): v is number => v !== null);
  const closes = gridDays.map((d) => d.close).filter((v): v is number => v !== null);
  const visible = boardAppts.filter((a) => gridDays.some((d) => d.key === a.dateKey));
  let gridStart = Math.min(opens.length ? Math.min(...opens) : 8 * 60, ...visible.map((a) => a.startMin));
  let gridEnd = Math.max(closes.length ? Math.max(...closes) : 18 * 60, ...visible.map((a) => a.endMin));
  gridStart = Math.max(0, Math.floor(gridStart / 60) * 60);
  gridEnd = Math.min(24 * 60, Math.ceil(gridEnd / 60) * 60);

  const prev = view === "month" ? addMonthsKey(date, -1) : addDaysToKey(date, view === "week" ? -7 : -1);
  const next = view === "month" ? addMonthsKey(date, 1) : addDaysToKey(date, view === "week" ? 7 : 1);
  const base = { loc: loc.id, view, res: resource === "tech" ? "tech" : undefined };
  const href = (p: Record<string, string | undefined>) => withParams("/admin/calendar", { ...base, date, ...p });

  const title =
    view === "month"
      ? new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${date.slice(0, 7)}-15T12:00:00Z`))
      : view === "week"
        ? `${dayLabel(fromKey, "short")} – ${dayLabel(addDaysToKey(toKey, -1), "short")}`
        : dayLabel(date, "long");

  const perms = {
    update: can(ctx, "calendar.update"),
    approve: can(ctx, "calendar.approve"),
    create: can(ctx, "calendar.create"),
    jobs: can(ctx, "jobs.view"),
    customers: can(ctx, "customers.view"),
  };

  return (
    <>
      <PageHeader
        title="Calendar"
        description={`${loc.name} · times shown in ${tz.replace("_", " ")}`}
        actions={
          perms.create ? (
            <LinkButton href={`/admin/calendar/new?locationId=${loc.id}&date=${date}`} size="sm">
              <Plus className="size-4" aria-hidden /> New appointment
            </LinkButton>
          ) : null
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {allowed.length > 1 ? (
          <nav aria-label="Location" className="flex rounded-lg border border-border bg-surface p-0.5">
            {allowed.map((l) => (
              <Link key={l.id} href={withParams("/admin/calendar", { ...base, loc: l.id, date })} aria-current={l.id === loc.id ? "page" : undefined} className={cn("rounded-md px-3 py-1.5 text-sm font-medium", l.id === loc.id ? "bg-surface-3 text-fg" : "text-muted hover:text-fg")}>
                {l.name}
              </Link>
            ))}
          </nav>
        ) : null}
        <nav aria-label="View" className="flex rounded-lg border border-border bg-surface p-0.5">
          {VIEWS.map((v) => (
            <Link key={v} href={href({ view: v })} aria-current={v === view ? "page" : undefined} className={cn("rounded-md px-3 py-1.5 text-sm font-medium capitalize", v === view ? "bg-brand text-brand-ink" : "text-muted hover:text-fg")}>
              {v}
            </Link>
          ))}
        </nav>
        {view === "resource" ? (
          <nav aria-label="Resource" className="flex rounded-lg border border-border bg-surface p-0.5">
            <Link href={href({ res: undefined })} aria-current={resource === "bay" ? "page" : undefined} className={cn("rounded-md px-3 py-1.5 text-sm font-medium", resource === "bay" ? "bg-surface-3 text-fg" : "text-muted hover:text-fg")}>
              Bays
            </Link>
            <Link href={href({ res: "tech" })} aria-current={resource === "tech" ? "page" : undefined} className={cn("rounded-md px-3 py-1.5 text-sm font-medium", resource === "tech" ? "bg-surface-3 text-fg" : "text-muted hover:text-fg")}>
              Technicians
            </Link>
          </nav>
        ) : null}
        <div className="ml-auto flex items-center gap-1">
          <Link href={href({ date: prev })} className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-surface hover:bg-surface-2" aria-label="Previous">
            <ChevronLeft className="size-4" />
          </Link>
          <Link href={href({ date: today })} className="inline-flex h-9 items-center rounded-lg border border-border bg-surface px-3 text-sm font-medium hover:bg-surface-2">
            Today
          </Link>
          <Link href={href({ date: next })} className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-surface hover:bg-surface-2" aria-label="Next">
            <ChevronRight className="size-4" />
          </Link>
          <form action="/admin/calendar" method="get" className="flex items-center gap-1">
            <input type="hidden" name="loc" value={loc.id} />
            <input type="hidden" name="view" value={view} />
            {resource === "tech" ? <input type="hidden" name="res" value="tech" /> : null}
            <label htmlFor="cal-date" className="sr-only">
              Go to date
            </label>
            <input id="cal-date" type="date" name="date" defaultValue={date} className="h-9 rounded-lg border border-border-strong bg-surface px-2 text-sm" />
            <button type="submit" className="h-9 rounded-lg bg-surface-3 px-3 text-sm font-medium hover:bg-border">
              Go
            </button>
          </form>
        </div>
      </div>

      <h2 className="mb-3 text-base font-semibold text-fg">{title}</h2>

      {closed.map((c) => (
        <Alert key={c.id} tone="warning" className="mb-3" title={`Closed ${dayLabel(c.date, "long")}`}>
          {c.reason}
        </Alert>
      ))}

      <CalendarBoard
        view={view}
        resource={resource}
        date={date}
        days={days}
        gridStart={gridStart}
        gridEnd={gridEnd}
        slotMin={loc.bookingRules.slotIntervalMin || 30}
        appointments={boardAppts}
        bays={bays.map((b) => ({ id: b.id, name: b.name }))}
        techs={techs}
        tz={tz}
        perms={perms}
        baseParams={{ loc: loc.id, ...(resource === "tech" ? { res: "tech" } : {}) }}
      />

      <Card className="mt-6">
        <CardHeader title="Waitlist" description={`Customers waiting for an opening at ${loc.name}. Offer them a slot when a cancellation frees one up.`} />
        <CardBody>
          <WaitlistPanel
            locationId={loc.id}
            canCreate={perms.create}
            canUpdate={perms.update}
            entries={waitlist.map(({ w, c }) => ({ id: w.id, customerId: w.customerId, customer: c ? customerName(c) : "—", phone: c?.phone ?? null, service: w.service, preferredDates: w.preferredDates, notes: w.notes, status: w.status, createdAt: w.createdAt.toISOString() }))}
          />
        </CardBody>
      </Card>
    </>
  );
}
