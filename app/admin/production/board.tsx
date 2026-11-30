"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { AlertTriangle, Clock, GripVertical } from "lucide-react";
import type { BoardCard } from "@/lib/services/production";
import { Badge } from "@/components/ui/primitives";
import { useToasts } from "@/components/ops/toast";
import { SinceLabel } from "@/components/ops/misc";
import { formatInTz } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { moveJobOnBoard } from "./actions";

type Column = { key: string; label: string; statuses: string[] };

function Card({ card, labels, showLocation, overlay }: { card: BoardCard; labels: Record<string, string>; showLocation: boolean; overlay?: boolean }) {
  const correction = card.status === "correction_required";
  return (
    <div className={cn("rounded-xl border bg-surface p-3 text-sm shadow-sm", correction ? "border-danger ring-1 ring-danger/40" : card.priority === "rush" ? "border-warning" : "border-border", overlay && "rotate-1 shadow-2xl ring-2 ring-brand")}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <GripVertical className="size-4 shrink-0 text-faint" aria-hidden />
          <Link href={`/admin/jobs/${card.id}`} className="font-semibold text-fg hover:underline" onPointerDown={(e) => e.stopPropagation()}>
            {card.number}
          </Link>
          {card.priority === "rush" ? <Badge tone="danger">Rush</Badge> : null}
          {correction ? (
            <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-danger">
              <AlertTriangle className="size-3.5" aria-hidden /> Fix
            </span>
          ) : null}
        </div>
        {card.leadInitials ? (
          <span title={card.leadName ?? undefined} className="flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-3 text-[11px] font-bold">
            {card.leadInitials}
          </span>
        ) : (
          <span title="No crew assigned" className="flex size-7 shrink-0 items-center justify-center rounded-full border border-dashed border-warning text-[11px] text-warning">
            ?
          </span>
        )}
      </div>
      <p className="mt-1.5 truncate font-medium">{card.subject}</p>
      <p className="truncate text-xs text-muted">{card.customer}</p>
      {card.film || card.vlt ? (
        <p className="mt-1.5 inline-flex max-w-full items-center rounded-md bg-brand/15 px-1.5 py-0.5 text-xs font-semibold text-fg">
          <span className="truncate">{[card.film, card.vlt ? `${card.vlt}%` : null].filter(Boolean).join(" · ")}</span>
        </p>
      ) : null}
      <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-muted">
        <span className="truncate">{card.scheduledStart ? formatInTz(card.scheduledStart, card.timezone, "short") : "Unscheduled"}</span>
        <span className="inline-flex items-center gap-1 whitespace-nowrap" title="Time in this stage">
          <Clock className="size-3" aria-hidden />
          <SinceLabel since={card.stageSince} />
        </span>
      </div>
      {card.status === "inspection_complete" || card.status === "completed" ? <p className="mt-1 text-[11px] font-medium text-info">{labels[card.status]}</p> : null}
      {showLocation ? <p className="mt-1 text-[11px] text-faint">{card.locationName}</p> : null}
    </div>
  );
}

function DraggableCard({ card, labels, showLocation, disabled }: { card: BoardCard; labels: Record<string, string>; showLocation: boolean; disabled: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: card.id, disabled });
  return (
    <li ref={setNodeRef} {...attributes} {...listeners} aria-label={`${card.number}, ${card.subject}, ${labels[card.status]}`} className={cn("touch-manipulation outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl", !disabled && "cursor-grab active:cursor-grabbing", isDragging && "opacity-30")}>
      <Card card={card} labels={labels} showLocation={showLocation} />
    </li>
  );
}

function ColumnView({ column, cards, labels, showLocation, canMove, highlight }: { column: Column; cards: BoardCard[]; labels: Record<string, string>; showLocation: boolean; canMove: boolean; highlight: "valid" | "invalid" | null }) {
  const { setNodeRef, isOver } = useDroppable({ id: column.key });
  return (
    <section ref={setNodeRef} aria-label={column.label} className={cn("flex w-72 shrink-0 flex-col rounded-xl border bg-surface-2 transition-colors", isOver && highlight === "valid" ? "border-brand bg-brand/10" : isOver && highlight === "invalid" ? "border-danger/60 bg-danger-bg" : highlight === "valid" ? "border-brand/40" : "border-border", column.key === "correction_required" && cards.length > 0 && "border-danger/50")}>
      <header className="flex items-center justify-between px-3 py-2.5">
        <h2 className={cn("text-sm font-semibold", column.key === "correction_required" && cards.length > 0 && "text-danger")}>{column.label}</h2>
        <span className="rounded-full bg-surface px-2 py-0.5 text-xs font-semibold text-muted">{cards.length}</span>
      </header>
      <ul className="flex min-h-32 flex-1 flex-col gap-2 px-2 pb-2">
        {cards.map((c) => (
          <DraggableCard key={c.id} card={c} labels={labels} showLocation={showLocation} disabled={!canMove} />
        ))}
        {cards.length === 0 ? <li className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-faint">Empty</li> : null}
      </ul>
    </section>
  );
}

export function ProductionBoard({ columns, cards, flow, labels, canMove, showLocation }: { columns: Column[]; cards: BoardCard[]; flow: Record<string, string[]>; labels: Record<string, string>; canMove: boolean; showLocation: boolean }) {
  const router = useRouter();
  const { push, node } = useToasts();
  const [, start] = useTransition();
  const [moved, setMoved] = useState<Record<string, string>>({});
  const [activeId, setActiveId] = useState<string | null>(null);
  const dragging = useRef(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }), useSensor(KeyboardSensor));

  useEffect(() => setMoved({}), [cards]);
  useEffect(() => {
    const id = window.setInterval(() => {
      if (!dragging.current && document.visibilityState === "visible") router.refresh();
    }, 30_000);
    return () => window.clearInterval(id);
  }, [router]);

  const columnOf = (c: BoardCard) => moved[c.id] ?? columns.find((col) => col.statuses.includes(c.status))?.key ?? c.status;
  const targetStatus = (card: BoardCard, colKey: string) => {
    const col = columns.find((c) => c.key === colKey);
    if (!col) return null;
    return col.statuses.find((s) => (flow[card.status] ?? []).includes(s)) ?? null;
  };
  const active = cards.find((c) => c.id === activeId) ?? null;

  const onDragStart = (e: DragStartEvent) => {
    dragging.current = true;
    setActiveId(String(e.active.id));
  };
  const onDragEnd = (e: DragEndEvent) => {
    dragging.current = false;
    setActiveId(null);
    const card = cards.find((c) => c.id === e.active.id);
    const colKey = e.over?.id ? String(e.over.id) : null;
    if (!card || !colKey || colKey === columnOf(card)) return;
    const to = targetStatus(card, colKey);
    const colLabel = columns.find((c) => c.key === colKey)?.label ?? colKey;
    if (!to) {
      push("danger", `${card.number}: can't go from "${labels[card.status]}" to "${colLabel}" in the normal flow. Open the job to override with a reason.`);
      return;
    }
    if (to === "checked_in") {
      push("info", `Opening the check-in form for ${card.number}…`);
      router.push(`/admin/jobs/${card.id}?tab=checkin`);
      return;
    }
    setMoved((m) => ({ ...m, [card.id]: colKey }));
    start(async () => {
      const res = await moveJobOnBoard({ jobId: card.id, to });
      if (!res.ok) {
        setMoved((m) => {
          const next = { ...m };
          delete next[card.id];
          return next;
        });
        push("danger", res.error ?? "Could not move the job.");
        return;
      }
      push("success", res.message ?? "Moved.");
      router.refresh();
    });
  };

  const highlight = (colKey: string): "valid" | "invalid" | null => {
    if (!active) return null;
    if (colKey === columnOf(active)) return null;
    return targetStatus(active, colKey) ? "valid" : "invalid";
  };

  return (
    <>
      <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => { dragging.current = false; setActiveId(null); }}>
        <div className="-mx-4 overflow-x-auto px-4 pb-4 scroll-thin sm:-mx-6 sm:px-6">
          <div className="flex gap-3">
            {columns.map((col) => (
              <ColumnView key={col.key} column={col} cards={cards.filter((c) => columnOf(c) === col.key)} labels={labels} showLocation={showLocation} canMove={canMove} highlight={highlight(col.key)} />
            ))}
          </div>
        </div>
        <DragOverlay>{active ? <Card card={active} labels={labels} showLocation={showLocation} overlay /> : null}</DragOverlay>
      </DndContext>
      {cards.length === 0 ? <p className="mt-2 text-sm text-muted">No active jobs right now. Scheduled installs appear here as their day approaches.</p> : null}
      {node}
    </>
  );
}
