"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Car, ClipboardCheck, Home, MapPin, Phone, User, Wrench, X } from "lucide-react";
import type { CalendarAppointment } from "@/lib/services/calendar";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Input, Select, Textarea } from "@/components/ui/field";
import { Badge, StatusBadge } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/dialog";
import { useToasts } from "@/components/ops/toast";
import { APPOINTMENT_BLOCK, APPOINTMENT_STATUS_LABELS, HATCHED_STATUSES, HATCH_STYLE } from "@/components/ops/styles";
import { formatInTz, zonedDateKey, zonedParts } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { cn, titleCase } from "@/lib/utils";
import { cancelAppointmentAction, confirmAppointmentAction, moveAppointment, noShowAction, rescheduleAppointmentAction } from "./actions";

export type BoardAppointment = CalendarAppointment & { dateKey: string; startMin: number; endMin: number };
export type BoardDay = { key: string; label: string; short: string; open: number | null; close: number | null; closure: string | null };
type Column = { key: string; label: string; sub?: string | null; dateKey: string; bayId?: string; techId?: string; unassigned?: boolean; color?: string | null };
type Placement = { colKey: string; startMin: number };

const HOUR_PX = 64;
const PX = HOUR_PX / 60;
const MOVABLE = ["confirmed", "pending_deposit"];
const ACTIVE = ["hold", "pending_deposit", "confirmed", "checked_in", "in_progress"];

function fmtMin(m: number) {
  const h = Math.floor(m / 60) % 24;
  const mm = m % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(mm).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

function lanes(items: { id: string; startMin: number; endMin: number }[]) {
  const out = new Map<string, { lane: number; lanes: number }>();
  const sorted = [...items].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
  let cluster: { id: string; lane: number }[] = [];
  let ends: number[] = [];
  let clusterEnd = -1;
  const flush = () => {
    for (const c of cluster) out.set(c.id, { lane: c.lane, lanes: Math.max(1, ends.length) });
    cluster = [];
    ends = [];
  };
  for (const it of sorted) {
    if (it.startMin >= clusterEnd) flush();
    let lane = ends.findIndex((e) => e <= it.startMin);
    if (lane === -1) {
      lane = ends.length;
      ends.push(it.endMin);
    } else ends[lane] = it.endMin;
    cluster.push({ id: it.id, lane });
    clusterEnd = Math.max(clusterEnd, it.endMin);
  }
  flush();
  return out;
}

export function CalendarBoard({
  view,
  resource,
  date,
  days,
  gridStart,
  gridEnd,
  slotMin,
  appointments,
  bays,
  techs,
  tz,
  perms,
  baseParams,
}: {
  view: "day" | "week" | "month" | "resource";
  resource: "bay" | "tech";
  date: string;
  days: BoardDay[];
  gridStart: number;
  gridEnd: number;
  slotMin: number;
  appointments: BoardAppointment[];
  bays: { id: string; name: string }[];
  techs: { id: string; name: string; initials: string; color: string }[];
  tz: string;
  perms: { update: boolean; approve: boolean; create: boolean; jobs: boolean; customers: boolean };
  baseParams: Record<string, string>;
}) {
  const router = useRouter();
  const { push, node: toasts } = useToasts();
  const [, startTransition] = useTransition();
  const [openId, setOpenId] = useState<string | null>(null);
  const [drag, setDrag] = useState<(Placement & { id: string }) | null>(null);
  const [overrides, setOverrides] = useState<Record<string, Placement>>({});
  const [now, setNow] = useState<{ key: string; min: number } | null>(null);
  const dragRef = useRef<{ id: string; originCol: string; originStart: number; duration: number; x: number; y: number; moved: boolean; target: Placement } | null>(null);
  const suppressClick = useRef(false);

  useEffect(() => setOverrides({}), [appointments]);
  useEffect(() => {
    const tick = () => {
      const p = zonedParts(new Date(), tz);
      setNow({ key: zonedDateKey(new Date(), tz), min: p.hour * 60 + p.minute });
    };
    tick();
    const id = window.setInterval(tick, 60_000);
    return () => window.clearInterval(id);
  }, [tz]);

  const bayIds = useMemo(() => new Set(bays.map((b) => b.id)), [bays]);
  const techIds = useMemo(() => new Set(techs.map((t) => t.id)), [techs]);
  const dayLabel = days.find((d) => d.key === date)?.label ?? date;

  const columns: Column[] = useMemo(() => {
    if (view === "week") return days.map((d) => ({ key: d.key, label: d.short, dateKey: d.key }));
    if (view === "resource") {
      const base: Column[] = resource === "bay" ? bays.map((b) => ({ key: `bay:${b.id}`, label: b.name, dateKey: date, bayId: b.id })) : techs.map((t) => ({ key: `tech:${t.id}`, label: t.name, sub: t.initials, dateKey: date, techId: t.id, color: t.color }));
      const hasLoose = appointments.some((a) => a.dateKey === date && (resource === "bay" ? !a.bayId || !bayIds.has(a.bayId) : !a.technicianId || !techIds.has(a.technicianId)));
      return hasLoose || base.length === 0 ? [...base, { key: "none", label: resource === "bay" ? "No bay / mobile" : "Unassigned", dateKey: date, unassigned: true }] : base;
    }
    return [{ key: date, label: dayLabel, dateKey: date }];
  }, [view, resource, days, bays, techs, date, dayLabel, appointments, bayIds, techIds]);

  const belongs = useCallback(
    (a: BoardAppointment, col: Column) => {
      if (a.dateKey !== col.dateKey) return false;
      if (view !== "resource") return true;
      if (resource === "bay") return col.unassigned ? !a.bayId || !bayIds.has(a.bayId) : a.bayId === col.bayId;
      return col.unassigned ? !a.technicianId || !techIds.has(a.technicianId) : a.technicianId === col.techId;
    },
    [view, resource, bayIds, techIds],
  );

  const placed = (a: BoardAppointment, col: Column) => {
    const o = overrides[a.id];
    if (o) return o.colKey === col.key;
    return belongs(a, col);
  };
  const startOf = (a: BoardAppointment) => overrides[a.id]?.startMin ?? a.startMin;

  const open = appointments.find((a) => a.id === openId) ?? null;
  const height = (gridEnd - gridStart) * PX;
  const hours: number[] = [];
  for (let m = gridStart; m < gridEnd; m += 60) hours.push(m);

  /* ── Drag and drop (pointer events; works with mouse, pen and touch) ── */
  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>, a: BoardAppointment, colKey: string) => {
    if (!perms.update || !MOVABLE.includes(a.status) || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const start = startOf(a);
    dragRef.current = { id: a.id, originCol: colKey, originStart: start, duration: a.endMin - a.startMin, x: e.clientX, y: e.clientY, moved: false, target: { colKey, startMin: start } };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
    d.moved = true;
    const hit = document.elementsFromPoint(e.clientX, e.clientY).find((el) => (el as HTMLElement).dataset?.dropCol) as HTMLElement | undefined;
    const colKey = hit?.dataset.dropCol ?? d.target.colKey;
    const raw = d.originStart + (e.clientY - d.y) / PX;
    const snapped = Math.round(raw / slotMin) * slotMin;
    const startMin = Math.min(Math.max(snapped, gridStart), gridEnd - d.duration);
    d.target = { colKey, startMin };
    setDrag({ id: d.id, colKey, startMin });
  };
  const endDrag = (commit: boolean) => {
    const d = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (!d || !d.moved) return;
    suppressClick.current = true;
    if (!commit) return;
    const { colKey, startMin } = d.target;
    if (colKey === d.originCol && startMin === d.originStart) return;
    const col = columns.find((c) => c.key === colKey);
    const appt = appointments.find((a) => a.id === d.id);
    if (!col || !appt) return;
    setOverrides((o) => ({ ...o, [d.id]: { colKey, startMin } }));
    startTransition(async () => {
      const res = await moveAppointment({ appointmentId: d.id, dateKey: col.dateKey, time: hhmm(startMin), bayId: col.bayId ?? null, technicianId: col.techId ?? null });
      if (!res.ok) {
        setOverrides((o) => {
          const next = { ...o };
          delete next[d.id];
          return next;
        });
        push("danger", res.error ?? "Could not move the appointment.");
        return;
      }
      push("success", `${appt.customerName ?? appt.title} moved to ${col.unassigned || view !== "resource" ? "" : `${col.label}, `}${col.dateKey === appt.dateKey ? "" : `${days.find((x) => x.key === col.dateKey)?.short ?? col.dateKey} `}${fmtMin(startMin)}.`);
      router.refresh();
    });
  };
  const onBlockClick = (a: BoardAppointment) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    setOpenId(a.id);
  };

  const dayHref = (key: string) => `/admin/calendar?${new URLSearchParams({ ...baseParams, view: "day", date: key }).toString()}`;

  /* ── Mobile agenda list ── */
  const listDays = view === "week" ? days : view === "month" ? days.filter((d) => d.key.slice(0, 7) === date.slice(0, 7)) : days.filter((d) => d.key === date);
  const mobile = (
    <div className="space-y-4 md:hidden">
      {listDays.map((d) => {
        const items = appointments.filter((a) => a.dateKey === d.key);
        if (!items.length && view === "month") return null;
        return (
          <section key={d.key}>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
              {d.label}
              {d.closure ? <span className="ml-2 text-warning">Closed — {d.closure}</span> : null}
            </h3>
            {items.length === 0 ? <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-sm text-muted">No appointments.</p> : null}
            <ul className="space-y-2">
              {items.map((a) => (
                <li key={a.id}>
                  <button type="button" onClick={() => setOpenId(a.id)} className={cn("w-full rounded-xl border border-l-4 p-3 text-left", APPOINTMENT_BLOCK[a.status])} style={HATCHED_STATUSES.includes(a.status) ? HATCH_STYLE : undefined}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">
                        {fmtMin(a.startMin)} – {fmtMin(a.endMin)}
                      </span>
                      <StatusBadge status={a.status} label={APPOINTMENT_STATUS_LABELS[a.status]} />
                    </div>
                    <p className="mt-1 font-medium">{a.customerName ?? "No customer"}</p>
                    <p className="text-sm text-muted">{a.vehicle ?? a.property ?? a.title}</p>
                    <p className="mt-1 text-xs text-muted">{[a.bayName, a.technicianName].filter(Boolean).join(" · ") || "Unassigned"}</p>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {view === "month" && !appointments.some((a) => a.dateKey.slice(0, 7) === date.slice(0, 7)) ? <p className="text-sm text-muted">No appointments this month.</p> : null}
    </div>
  );

  /* ── Month grid ── */
  const monthGrid = (
    <div className="hidden overflow-hidden rounded-xl border border-border bg-surface md:block">
      <div className="grid grid-cols-7 border-b border-border bg-surface-2 text-xs font-semibold uppercase tracking-wide text-muted">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <div key={d} className="px-2 py-2">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((d) => {
          const items = appointments.filter((a) => a.dateKey === d.key);
          const outside = d.key.slice(0, 7) !== date.slice(0, 7);
          const isToday = now?.key === d.key;
          return (
            <Link key={d.key} href={dayHref(d.key)} className={cn("min-h-28 border-b border-l border-border p-1.5 hover:bg-surface-2", outside && "bg-surface-2/60 text-faint", (d.open === null || d.closure) && "bg-surface-2")}>
              <div className="mb-1 flex items-center justify-between">
                <span className={cn("text-xs font-semibold", isToday && "rounded-full bg-brand px-1.5 py-0.5 text-brand-ink")}>{Number(d.key.slice(8))}</span>
                {items.length ? <Badge tone="info">{items.length}</Badge> : null}
              </div>
              {d.closure ? <p className="mb-1 truncate text-[11px] font-medium text-warning">Closed: {d.closure}</p> : d.open === null ? <p className="mb-1 text-[11px] text-faint">Closed</p> : null}
              <div className="space-y-0.5">
                {items.slice(0, 3).map((a) => (
                  <div key={a.id} className={cn("truncate rounded border-l-2 px-1 py-0.5 text-[11px]", APPOINTMENT_BLOCK[a.status])} style={HATCHED_STATUSES.includes(a.status) ? HATCH_STYLE : undefined}>
                    <span className="font-semibold">{fmtMin(a.startMin)}</span> {a.customerName ?? a.title}
                  </div>
                ))}
                {items.length > 3 ? <p className="text-[11px] text-muted">+{items.length - 3} more</p> : null}
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );

  /* ── Time grid (day / week / resource) ── */
  const colMinWidth = view === "week" ? 120 : view === "resource" ? 160 : 280;
  const timeGrid = (
    <div className="hidden overflow-hidden rounded-xl border border-border bg-surface md:block">
      <div className="max-h-[72vh] overflow-auto scroll-thin">
        <div style={{ minWidth: 56 + columns.length * colMinWidth }}>
          <div className="sticky top-0 z-30 flex border-b border-border bg-surface-2">
            <div className="sticky left-0 z-10 w-14 shrink-0 bg-surface-2" />
            {columns.map((c) => {
              const d = days.find((x) => x.key === c.dateKey);
              const isToday = now?.key === c.dateKey && view === "week";
              return (
                <div key={c.key} className="flex-1 border-l border-border px-2 py-2" style={{ minWidth: colMinWidth }}>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-fg">
                    {c.color ? <span className="size-2.5 rounded-full" style={{ background: c.color }} aria-hidden /> : null}
                    {view === "week" ? (
                      <Link href={dayHref(c.dateKey)} className={cn("hover:underline", isToday && "rounded-full bg-brand px-2 py-0.5 text-brand-ink")}>
                        {c.label}
                      </Link>
                    ) : (
                      <span>{c.label}</span>
                    )}
                  </div>
                  <p className="text-[11px] text-muted">{d?.closure ? `Closed — ${d.closure}` : d?.open === null || d?.open === undefined ? "Closed" : `${fmtMin(d.open)} – ${fmtMin(d.close ?? d.open)}`}</p>
                </div>
              );
            })}
          </div>
          <div className="flex">
            <div className="sticky left-0 z-20 w-14 shrink-0 border-r border-border bg-surface" style={{ height }}>
              {hours.map((m) => (
                <div key={m} className="absolute right-1.5 -translate-y-1/2 text-[10px] font-medium text-faint" style={{ top: (m - gridStart) * PX }}>
                  {m === gridStart ? "" : fmtMin(m).replace(":00", "")}
                </div>
              ))}
            </div>
            {columns.map((col) => {
              const d = days.find((x) => x.key === col.dateKey);
              const items = appointments.filter((a) => placed(a, col)).map((a) => ({ a, startMin: startOf(a), endMin: startOf(a) + (a.endMin - a.startMin) }));
              const layout = lanes(items.map((i) => ({ id: i.a.id, startMin: i.startMin, endMin: i.endMin })));
              const closedAll = !d || d.open === null || Boolean(d.closure);
              return (
                <div key={col.key} data-drop-col={col.key} className={cn("relative flex-1 border-l border-border", drag?.colKey === col.key && "bg-brand/5")} style={{ height, minWidth: colMinWidth }}>
                  {closedAll ? (
                    <div className="absolute inset-0 bg-surface-2" style={HATCH_STYLE} aria-hidden />
                  ) : (
                    <>
                      {d!.open! > gridStart ? <div className="absolute inset-x-0 top-0 bg-surface-2" style={{ height: (d!.open! - gridStart) * PX }} aria-hidden /> : null}
                      {d!.close! < gridEnd ? <div className="absolute inset-x-0 bottom-0 bg-surface-2" style={{ height: (gridEnd - d!.close!) * PX }} aria-hidden /> : null}
                    </>
                  )}
                  {hours.map((m) => (
                    <div key={m} aria-hidden>
                      <div className="absolute inset-x-0 border-t border-border" style={{ top: (m - gridStart) * PX }} />
                      <div className="absolute inset-x-0 border-t border-dashed border-border/60" style={{ top: (m - gridStart + 30) * PX }} />
                    </div>
                  ))}
                  {now && now.key === col.dateKey && now.min >= gridStart && now.min <= gridEnd ? (
                    <div className="pointer-events-none absolute inset-x-0 z-20 flex items-center" style={{ top: (now.min - gridStart) * PX }} aria-label="Current time">
                      <span className="-ml-1 size-2 rounded-full bg-danger" />
                      <span className="h-px flex-1 bg-danger" />
                    </div>
                  ) : null}
                  {items.map(({ a, startMin, endMin }) => {
                    const l = layout.get(a.id) ?? { lane: 0, lanes: 1 };
                    const movable = perms.update && MOVABLE.includes(a.status);
                    const dragging = drag?.id === a.id;
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onPointerDown={(e) => onPointerDown(e, a, col.key)}
                        onPointerMove={onPointerMove}
                        onPointerUp={() => endDrag(true)}
                        onPointerCancel={() => endDrag(false)}
                        onClick={() => onBlockClick(a)}
                        aria-label={`${a.customerName ?? a.title}, ${fmtMin(startMin)} to ${fmtMin(endMin)}, ${APPOINTMENT_STATUS_LABELS[a.status] ?? a.status}${movable ? ". Drag to reschedule." : ""}`}
                        className={cn(
                          "absolute z-10 overflow-hidden rounded-md border border-l-4 px-1.5 py-1 text-left text-xs text-fg shadow-sm transition-shadow hover:shadow-md focus-visible:z-20",
                          APPOINTMENT_BLOCK[a.status],
                          movable && "cursor-grab touch-none active:cursor-grabbing",
                          dragging && "opacity-40",
                          overrides[a.id] && "animate-pulse",
                        )}
                        style={{
                          top: (startMin - gridStart) * PX + 1,
                          height: Math.max(24, (endMin - startMin) * PX - 2),
                          left: `calc(${(l.lane / l.lanes) * 100}% + 2px)`,
                          width: `calc(${100 / l.lanes}% - 4px)`,
                          ...(HATCHED_STATUSES.includes(a.status) ? HATCH_STYLE : {}),
                        }}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate font-semibold">
                            {fmtMin(startMin)} – {fmtMin(endMin)}
                          </span>
                          {a.technicianInitials ? (
                            <span className="flex size-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-black ring-1 ring-black/10" style={{ background: a.technicianColor ?? "#e5e5e5" }} title={a.technicianName ?? undefined}>
                              {a.technicianInitials}
                            </span>
                          ) : null}
                        </div>
                        <p className="truncate font-medium">{a.customerName ?? "No customer"}</p>
                        <p className="truncate text-muted">{a.vehicle ?? a.property ?? a.title}</p>
                        {view !== "resource" && a.bayName ? <p className="truncate text-[10px] text-faint">{a.bayName}</p> : null}
                      </button>
                    );
                  })}
                  {drag && drag.colKey === col.key
                    ? (() => {
                        const a = appointments.find((x) => x.id === drag.id);
                        if (!a) return null;
                        const dur = a.endMin - a.startMin;
                        return (
                          <div className="pointer-events-none absolute inset-x-1 z-40 rounded-md border-2 border-dashed border-brand bg-brand/25 px-1.5 py-1 text-xs font-semibold text-fg shadow-lg" style={{ top: (drag.startMin - gridStart) * PX + 1, height: Math.max(24, dur * PX - 2) }}>
                            {fmtMin(drag.startMin)} – {fmtMin(drag.startMin + dur)}
                            <span className="block truncate font-normal">{a.customerName ?? a.title}</span>
                          </div>
                        );
                      })()
                    : null}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <div className="mb-3 hidden flex-wrap items-center gap-3 text-xs text-muted md:flex">
        {(["confirmed", "pending_deposit", "checked_in", "in_progress", "completed", "no_show"] as const).map((s) => (
          <span key={s} className="inline-flex items-center gap-1.5">
            <span className={cn("inline-block size-3 rounded-sm border border-l-4", APPOINTMENT_BLOCK[s])} style={HATCHED_STATUSES.includes(s) ? HATCH_STYLE : undefined} aria-hidden />
            {APPOINTMENT_STATUS_LABELS[s]}
          </span>
        ))}
        {perms.update && view !== "month" ? <span className="ml-auto">Drag confirmed or pending appointments to reschedule · snaps to {slotMin} min</span> : null}
      </div>
      {view === "month" ? monthGrid : timeGrid}
      {mobile}
      {open ? <AppointmentDrawer appt={open} tz={tz} perms={perms} bays={bays} techs={techs} onClose={() => setOpenId(null)} onDone={(m) => push("success", m)} /> : null}
      {toasts}
    </>
  );
}

function AppointmentDrawer({
  appt: a,
  tz,
  perms,
  bays,
  techs,
  onClose,
  onDone,
}: {
  appt: BoardAppointment;
  tz: string;
  perms: { update: boolean; approve: boolean; create: boolean; jobs: boolean; customers: boolean };
  bays: { id: string; name: string }[];
  techs: { id: string; name: string }[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const started = new Date(a.startsAt).getTime() <= Date.now();
  const finish = (m: string) => {
    onDone(m);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-labelledby="appt-drawer-title">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} aria-hidden />
      <aside className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col border-l border-border bg-surface shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <StatusBadge status={a.status} label={APPOINTMENT_STATUS_LABELS[a.status]} />
              <Badge>{titleCase(a.kind)}</Badge>
              {a.isMobile ? <Badge tone="info">Mobile</Badge> : null}
            </div>
            <h2 id="appt-drawer-title" className="text-lg font-semibold leading-snug">
              {a.title}
            </h2>
            <p className="mt-0.5 text-sm text-muted">
              {formatInTz(a.startsAt, tz, "weekday")} · {formatInTz(a.startsAt, tz, "time")} – {formatInTz(a.endsAt, tz, "time")}
            </p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} className="rounded-md p-1 text-muted hover:bg-surface-2 hover:text-fg" aria-label="Close details">
            <X className="size-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          <dl className="space-y-2.5 text-sm">
            <Row icon={User} label="Customer">
              {a.customerId && perms.customers ? (
                <Link href={`/admin/customers/${a.customerId}`} className="font-medium hover:underline">
                  {a.customerName}
                </Link>
              ) : (
                (a.customerName ?? "—")
              )}
            </Row>
            {a.customerPhone ? (
              <Row icon={Phone} label="Phone">
                <a href={`tel:${a.customerPhone}`} className="hover:underline">
                  {a.customerPhone}
                </a>
              </Row>
            ) : null}
            {a.vehicle ? <Row icon={Car} label="Vehicle">{a.vehicle}</Row> : null}
            {a.property ? <Row icon={Home} label="Property">{a.property}</Row> : null}
            {a.isMobile && a.address ? <Row icon={MapPin} label="Address">{a.address}</Row> : null}
            <Row icon={Wrench} label="Bay · Technician">{[a.bayName ?? "No bay", a.technicianName ?? "Unassigned"].join(" · ")}</Row>
            {a.jobId ? (
              <Row icon={ClipboardCheck} label="Job">
                {perms.jobs ? (
                  <Link href={`/admin/jobs/${a.jobId}`} className="font-medium hover:underline">
                    {a.jobNumber ?? "Open job"}
                  </Link>
                ) : (
                  a.jobNumber
                )}
                {a.jobStatus ? <StatusBadge className="ml-2" status={a.jobStatus} /> : null}
              </Row>
            ) : null}
            <Row icon={CalendarClock} label="Booked via">
              {titleCase(a.createdVia)}
              {a.depositCents > 0 ? ` · deposit ${formatCents(a.depositCents)}` : ""}
            </Row>
          </dl>
          {a.notes ? <p className="whitespace-pre-wrap rounded-lg bg-surface-2 px-3 py-2 text-sm">{a.notes}</p> : null}
          {a.status === "pending_deposit" || a.status === "hold" ? (
            <p className="rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning">
              Deposit not yet received{a.holdExpiresAt ? ` · hold expires ${formatInTz(a.holdExpiresAt, tz, "short")}` : ""}.
            </p>
          ) : null}

          <div className="flex flex-wrap gap-2">
            {a.jobId && perms.jobs && ["confirmed", "pending_deposit"].includes(a.status) ? (
              <LinkButton href={`/admin/jobs/${a.jobId}?tab=checkin`} size="sm">
                <ClipboardCheck className="size-4" aria-hidden /> Check in
              </LinkButton>
            ) : null}
            {a.jobId && perms.jobs ? (
              <LinkButton href={`/admin/jobs/${a.jobId}`} size="sm" variant="outline">
                Open job
              </LinkButton>
            ) : null}
            {a.customerId && perms.customers ? (
              <LinkButton href={`/admin/customers/${a.customerId}`} size="sm" variant="outline">
                Open customer
              </LinkButton>
            ) : null}
          </div>

          {perms.update && perms.approve && ["hold", "pending_deposit"].includes(a.status) ? (
            <section className="rounded-xl border border-border p-4">
              <h3 className="text-sm font-semibold">Confirm without deposit</h3>
              <p className="mb-3 mt-0.5 text-xs text-muted">The deposit hasn&apos;t been paid. Confirming is recorded in the audit log with your reason.</p>
              <ActionForm action={confirmAppointmentAction} onSuccess={(s) => finish(s.message ?? "Confirmed.")}>
                {(state) => (
                  <>
                    <input type="hidden" name="appointmentId" value={a.id} />
                    <Textarea name="reason" label="Reason" rows={2} required placeholder="e.g. Deposit taken by phone; card on file" error={fieldError(state, "reason")} />
                    <SubmitButton size="sm" className="mt-3" pendingLabel="Confirming…">
                      Confirm appointment
                    </SubmitButton>
                  </>
                )}
              </ActionForm>
            </section>
          ) : null}

          {perms.update && MOVABLE.includes(a.status) ? (
            <details className="group rounded-xl border border-border p-4">
              <summary className="cursor-pointer text-sm font-semibold">Reschedule</summary>
              <ActionForm action={rescheduleAppointmentAction} onSuccess={(s) => finish(s.message ?? "Rescheduled.")} className="mt-3">
                {(state) => (
                  <div className="grid grid-cols-2 gap-3">
                    <input type="hidden" name="appointmentId" value={a.id} />
                    <Input type="date" name="date" label="Date" defaultValue={a.dateKey} required error={fieldError(state, "date")} />
                    <Input type="time" name="time" label="Start time" step={300} defaultValue={hhmm(a.startMin)} required error={fieldError(state, "time")} />
                    <Select name="bayId" label="Bay" defaultValue={a.bayId ?? ""} placeholder="Keep / auto" options={bays.map((b) => ({ value: b.id, label: b.name }))} error={fieldError(state, "bayId")} />
                    <Select name="technicianId" label="Technician" defaultValue={a.technicianId ?? ""} placeholder="Keep / auto" options={techs.map((t) => ({ value: t.id, label: t.name }))} error={fieldError(state, "technicianId")} />
                    <div className="col-span-2">
                      <SubmitButton size="sm" pendingLabel="Saving…">
                        Move appointment
                      </SubmitButton>
                    </div>
                  </div>
                )}
              </ActionForm>
            </details>
          ) : null}

          {perms.update && ["hold", "pending_deposit", "confirmed"].includes(a.status) && started ? (
            <section className="rounded-xl border border-border p-4">
              <h3 className="text-sm font-semibold">Customer didn&apos;t arrive?</h3>
              <ActionForm action={noShowAction} onSuccess={(s) => finish(s.message ?? "Marked as a no-show.")} className="mt-2">
                <input type="hidden" name="appointmentId" value={a.id} />
                <Input name="note" label="Note (optional)" placeholder="Called twice, no answer" />
                <div className="mt-3">
                  <ConfirmSubmit message="Mark this appointment as a no-show? The linked job returns to Pending so it can be rebooked." variant="outline">
                    Mark no-show
                  </ConfirmSubmit>
                </div>
              </ActionForm>
            </section>
          ) : null}

          {perms.update && ACTIVE.includes(a.status) ? (
            <details className="rounded-xl border border-danger/30 p-4">
              <summary className="cursor-pointer text-sm font-semibold text-danger">Cancel appointment</summary>
              <ActionForm action={cancelAppointmentAction} onSuccess={(s) => finish(s.message ?? "Cancelled.")} className="mt-3">
                {(state) => (
                  <>
                    <input type="hidden" name="appointmentId" value={a.id} />
                    <Textarea name="reason" label="Reason" rows={2} required placeholder="Customer requested; weather; …" error={fieldError(state, "reason")} />
                    <div className="mt-3">
                      <ConfirmSubmit message="Cancel this appointment? A linked job that hasn't started returns to Pending so it can be rebooked.">Cancel appointment</ConfirmSubmit>
                    </div>
                  </>
                )}
              </ActionForm>
            </details>
          ) : null}
          {a.cancelReason ? <p className="text-sm text-muted">Cancellation reason: {a.cancelReason}</p> : null}
        </div>
      </aside>
    </div>
  );
}

function Row({ icon: Icon, label, children }: { icon: React.ComponentType<{ className?: string }>; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2.5">
      <Icon className="mt-0.5 size-4 shrink-0 text-faint" aria-hidden />
      <div className="min-w-0">
        <dt className="text-xs text-muted">{label}</dt>
        <dd className="text-fg">{children}</dd>
      </div>
    </div>
  );
}
