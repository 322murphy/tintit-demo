"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { AlertCircle, CalendarClock, GripVertical, Loader2 } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { formatCents } from "@/lib/money";
import { cn, initials } from "@/lib/utils";
import { moveLead } from "./actions";

export type BoardStage = { key: string; name: string; kind: "open" | "won" | "lost"; probability: number };
export type BoardLead = {
  id: string;
  title: string;
  customer: string;
  valueCents: number;
  stageKey: string;
  assignee: string | null;
  followUp: string | null;
  overdue: boolean;
  source: string;
  age: string;
};

export function LeadBoard({ stages, leads, canMove }: { stages: BoardStage[]; leads: BoardLead[]; canMove: boolean }) {
  const router = useRouter();
  const [items, setItems] = useState(leads);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [pendingLost, setPendingLost] = useState<{ leadId: string; stageKey: string } | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  useEffect(() => setItems(leads), [leads]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));
  const byStage = useMemo(() => {
    const m = new Map<string, BoardLead[]>();
    for (const s of stages) m.set(s.key, []);
    for (const l of items) (m.get(l.stageKey) ?? m.set(l.stageKey, []).get(l.stageKey)!).push(l);
    return m;
  }, [items, stages]);
  const active = items.find((l) => l.id === activeId) ?? null;
  const stageName = (k: string) => stages.find((s) => s.key === k)?.name ?? k;

  const commit = (leadId: string, stageKey: string, lostReason?: string) => {
    const prev = items;
    const lead = prev.find((l) => l.id === leadId);
    if (!lead || lead.stageKey === stageKey) return;
    setError(null);
    setItems((cur) => cur.map((l) => (l.id === leadId ? { ...l, stageKey } : l)));
    setSaving(leadId);
    startTransition(async () => {
      const res = await moveLead(leadId, stageKey, lostReason ?? null);
      setSaving(null);
      if (!res.ok) {
        setItems(prev);
        setError(`Couldn't move “${lead.title}” to ${stageName(stageKey)}: ${res.error ?? "unknown error"}`);
        return;
      }
      router.refresh();
    });
  };

  const request = (leadId: string, stageKey: string) => {
    const stage = stages.find((s) => s.key === stageKey);
    if (!stage) return;
    if (stage.kind === "lost") {
      setReason("");
      setPendingLost({ leadId, stageKey });
      return;
    }
    commit(leadId, stageKey);
  };

  const onDragStart = (e: DragStartEvent) => setActiveId(String(e.active.id));
  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null);
    if (!e.over) return;
    request(String(e.active.id), String(e.over.id));
  };

  return (
    <div>
      {error ? (
        <p role="alert" className="mb-3 flex items-start gap-2 rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden /> {error}
        </p>
      ) : null}
      <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
        <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-4 scroll-thin sm:-mx-6 sm:px-6" role="list" aria-label="Pipeline stages">
          {stages.map((s) => {
            const list = byStage.get(s.key) ?? [];
            return <Column key={s.key} stage={s} leads={list} stages={stages} canMove={canMove} saving={saving} onMove={request} />;
          })}
        </div>
        <DragOverlay>{active ? <CardBody lead={active} dragging /> : null}</DragOverlay>
      </DndContext>

      <Dialog
        open={pendingLost !== null}
        onOpenChange={(o) => {
          if (!o) setPendingLost(null);
        }}
        title="Why was this lead lost?"
        description="Lost reasons feed the conversion report."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!pendingLost || !reason.trim()) return;
            commit(pendingLost.leadId, pendingLost.stageKey, reason.trim());
            setPendingLost(null);
          }}
          className="space-y-3"
        >
          <div className="flex flex-wrap gap-1.5">
            {["Price", "Went with competitor", "No response", "Timing / postponed", "Outside service area", "Not a fit"].map((r) => (
              <button key={r} type="button" onClick={() => setReason(r)} className={cn("rounded-full border px-2.5 py-0.5 text-xs", reason === r ? "border-brand bg-brand/15" : "border-border hover:bg-surface-2")}>
                {r}
              </button>
            ))}
          </div>
          <Textarea name="lostReason" label="Reason" required value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={2} />
          <div className="flex gap-2">
            <Button type="submit" variant="danger" disabled={!reason.trim()}>
              Mark as lost
            </Button>
            <Button variant="ghost" onClick={() => setPendingLost(null)}>
              Cancel
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

function Column({ stage, leads, stages, canMove, saving, onMove }: { stage: BoardStage; leads: BoardLead[]; stages: BoardStage[]; canMove: boolean; saving: string | null; onMove: (leadId: string, stageKey: string) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.key, disabled: !canMove });
  const total = leads.reduce((s, l) => s + l.valueCents, 0);
  return (
    <section ref={setNodeRef} role="listitem" aria-label={`${stage.name}: ${leads.length} leads`} className={cn("flex w-72 shrink-0 flex-col rounded-xl border bg-surface-2 transition-colors", isOver ? "border-brand bg-brand/5" : "border-border")}>
      <header className="sticky top-0 border-b border-border px-3 py-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="truncate text-sm font-semibold">{stage.name}</h2>
          <span className={cn("rounded-full px-2 text-xs font-medium", stage.kind === "won" ? "bg-success-bg text-success" : stage.kind === "lost" ? "bg-danger-bg text-danger" : "bg-surface-3 text-muted")}>{leads.length}</span>
        </div>
        <p className="tabular text-xs text-muted">
          {formatCents(total, { compact: total >= 100000 })} · {stage.probability}%
        </p>
      </header>
      <div className="flex min-h-24 flex-1 flex-col gap-2 p-2">
        {leads.length === 0 ? <p className="rounded-lg border border-dashed border-border px-2 py-4 text-center text-xs text-faint">Drop leads here</p> : null}
        {leads.map((l) => (
          <DraggableCard key={l.id} lead={l} stages={stages} canMove={canMove} saving={saving === l.id} onMove={onMove} />
        ))}
      </div>
    </section>
  );
}

function DraggableCard({ lead, stages, canMove, saving, onMove }: { lead: BoardLead; stages: BoardStage[]; canMove: boolean; saving: boolean; onMove: (leadId: string, stageKey: string) => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: lead.id, disabled: !canMove });
  return (
    <div ref={setNodeRef} className={cn(isDragging && "opacity-40")}>
      <CardBody lead={lead} handle={canMove ? { ...attributes, ...listeners } : undefined} saving={saving}>
        {canMove ? (
          <label className="mt-2 block">
            <span className="sr-only">Move {lead.title} to stage</span>
            <select
              value={lead.stageKey}
              onChange={(e) => onMove(lead.id, e.target.value)}
              onPointerDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              className="h-7 w-full rounded-md border border-border bg-surface px-1.5 text-xs text-muted"
            >
              {stages.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </CardBody>
    </div>
  );
}

function CardBody({ lead, handle, dragging, saving, children }: { lead: BoardLead; handle?: React.HTMLAttributes<HTMLElement>; dragging?: boolean; saving?: boolean; children?: React.ReactNode }) {
  return (
    <article className={cn("rounded-lg border bg-surface p-2.5 text-sm shadow-sm", lead.overdue ? "border-danger/50" : "border-border", dragging && "rotate-2 shadow-xl ring-2 ring-brand")}>
      <div className="flex items-start gap-1.5">
        {handle ? (
          <button type="button" {...handle} className="-ml-1 mt-0.5 cursor-grab rounded p-0.5 text-faint hover:bg-surface-2 hover:text-fg active:cursor-grabbing" aria-label={`Drag ${lead.title}`}>
            <GripVertical className="size-4" aria-hidden />
          </button>
        ) : null}
        <div className="min-w-0 flex-1">
          <Link href={`/admin/leads/${lead.id}`} className="block truncate font-medium text-fg hover:underline" title={lead.title}>
            {lead.title}
          </Link>
          <p className="truncate text-xs text-muted">{lead.customer}</p>
        </div>
        {saving ? <Loader2 className="size-3.5 animate-spin text-faint" aria-label="Saving" /> : null}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 text-xs">
        <span className="tabular font-semibold">{lead.valueCents ? formatCents(lead.valueCents) : <span className="font-normal text-faint">No value</span>}</span>
        <span className="flex items-center gap-1.5 text-muted">
          <span className="rounded bg-surface-3 px-1">{lead.source}</span>
          {lead.assignee ? (
            <span title={lead.assignee} className="flex size-5 items-center justify-center rounded-full bg-brand/20 text-[10px] font-semibold text-fg">
              {initials(lead.assignee)}
            </span>
          ) : null}
        </span>
      </div>
      {lead.followUp ? (
        <p className={cn("mt-1 flex items-center gap-1 text-xs", lead.overdue ? "font-medium text-danger" : "text-muted")}>
          <CalendarClock className="size-3" aria-hidden /> {lead.overdue ? "Overdue · " : ""}
          {lead.followUp}
        </p>
      ) : null}
      <p className="mt-0.5 text-[11px] text-faint">Opened {lead.age}</p>
      {children}
    </article>
  );
}
