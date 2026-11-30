"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Plus, X } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Dialog, ConfirmSubmit } from "@/components/ui/dialog";
import { Input, Select, Textarea, Label, inputClass } from "@/components/ui/field";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { addCommentAction, createTaskAction, deleteTaskAction, searchRelatedAction, setTaskStatusAction, updateTaskAction } from "./actions";

type Opt = { value: string; label: string };
const PRIORITIES: Opt[] = [
  { value: "normal", label: "Normal" },
  { value: "high", label: "High" },
  { value: "urgent", label: "Urgent" },
  { value: "low", label: "Low" },
];
const RECURRENCE: Opt[] = [
  { value: "none", label: "Does not repeat" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
];

function RelatedPicker({ types, initial }: { types: Opt[]; initial?: { type: string; id: string; label: string } | null }) {
  const [type, setType] = useState(initial?.type ?? "");
  const [picked, setPicked] = useState<{ id: string; label: string } | null>(initial ? { id: initial.id, label: initial.label } : null);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ id: string; label: string; detail: string }[]>([]);
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (!type || q.trim().length < 2) return;
    timer.current = setTimeout(() => start(async () => setResults(await searchRelatedAction(type, q))), 250);
  }, [q, type]);
  return (
    <div className="grid gap-3 sm:col-span-2 sm:grid-cols-[180px_1fr]">
      <Select
        label="Related to"
        name="relatedType"
        value={type}
        onChange={(e) => {
          setType(e.target.value);
          setPicked(null);
          setResults([]);
          setQ("");
        }}
        placeholder="Nothing"
        options={types}
      />
      <div className="relative">
        <Label htmlFor="relatedSearch">Record</Label>
        <input type="hidden" name="relatedId" value={picked?.id ?? ""} />
        {picked ? (
          <div className="flex h-10 items-center justify-between rounded-lg border border-border-strong bg-surface-2 px-3 text-sm">
            <span className="truncate">{picked.label}</span>
            <button type="button" onClick={() => setPicked(null)} className="text-muted hover:text-fg" aria-label="Clear related record">
              <X className="size-4" />
            </button>
          </div>
        ) : (
          <>
            <input id="relatedSearch" disabled={!type} value={q} onChange={(e) => setQ(e.target.value)} placeholder={type ? "Search by name or number…" : "Choose a type first"} className={inputClass} autoComplete="off" />
            {type && q.trim().length >= 2 ? (
              <ul className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-border bg-surface p-1 shadow-xl">
                {pending && !results.length ? <li className="px-3 py-2 text-sm text-muted">Searching…</li> : null}
                {!pending && !results.length ? <li className="px-3 py-2 text-sm text-muted">No matches.</li> : null}
                {results.map((r) => (
                  <li key={r.id}>
                    <button type="button" onClick={() => setPicked({ id: r.id, label: r.label })} className="w-full rounded-md px-3 py-1.5 text-left hover:bg-surface-2">
                      <span className="block text-sm font-medium">{r.label}</span>
                      <span className="block truncate text-xs text-muted">{r.detail}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

export function TaskFields({ staff, departments, relatedTypes, defaults, withRelated = true, parentId }: { staff: Opt[]; departments: Opt[]; relatedTypes: Opt[]; defaults?: { assignedTo?: string; relatedType?: string; relatedId?: string; relatedLabel?: string }; withRelated?: boolean; parentId?: string }) {
  return (
    <ActionForm action={createTaskAction} resetOnSuccess successMessage={parentId ? "Subtask added." : "Task created."}>
      {(state) => (
        <div className="grid gap-3 sm:grid-cols-2">
          {parentId ? <input type="hidden" name="parentId" value={parentId} /> : null}
          <Input label="Title" name="title" required wrapperClassName="sm:col-span-2" error={fieldError(state, "title")} />
          {!parentId ? <Textarea label="Description" name="description" rows={2} wrapperClassName="sm:col-span-2" /> : null}
          <Select label="Priority" name="priority" defaultValue="normal" options={PRIORITIES} />
          <Select label="Assignee" name="assignedTo" defaultValue={defaults?.assignedTo ?? ""} placeholder="Unassigned" options={staff} error={fieldError(state, "assignedTo")} />
          <Input label="Due date" name="dueDate" type="date" error={fieldError(state, "dueDate")} />
          <Input label="Due time" name="dueTime" type="time" defaultValue="17:00" />
          {!parentId ? <Select label="Department" name="department" defaultValue="" placeholder="—" options={departments} /> : null}
          {!parentId ? <Select label="Repeats" name="recurrence" defaultValue="none" options={RECURRENCE} hint="Completing it creates the next one" /> : <input type="hidden" name="recurrence" value="none" />}
          {withRelated && !parentId ? <RelatedPicker types={relatedTypes} initial={defaults?.relatedType && defaults.relatedId ? { type: defaults.relatedType, id: defaults.relatedId, label: defaults.relatedLabel ?? defaults.relatedId } : null} /> : null}
          {fieldError(state, "relatedId") ? <p className="text-xs text-danger sm:col-span-2">{fieldError(state, "relatedId")}</p> : null}
          <div className="sm:col-span-2">
            <SubmitButton pendingLabel="Saving…">{parentId ? "Add subtask" : "Create task"}</SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}

export function NewTaskDialog(props: { initiallyOpen: boolean; staff: Opt[]; departments: Opt[]; relatedTypes: Opt[]; defaults?: { assignedTo?: string; relatedType?: string; relatedId?: string; relatedLabel?: string } }) {
  const [open, setOpen] = useState(props.initiallyOpen);
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={buttonClass("primary", "sm")}>
        <Plus className="size-4" aria-hidden /> New task
      </button>
      <Dialog
        title="New task"
        size="lg"
        open={open}
        onOpenChange={(v) => {
          setOpen(v);
          if (!v && sp.get("new")) {
            const next = new URLSearchParams(sp.toString());
            ["new", "relatedType", "relatedId", "assignee"].forEach((k) => next.delete(k));
            router.replace(next.size ? `${pathname}?${next}` : pathname);
          }
        }}
      >
        <TaskFields staff={props.staff} departments={props.departments} relatedTypes={props.relatedTypes} defaults={props.defaults} />
      </Dialog>
    </>
  );
}

export function StatusSelect({ id, status, disabled }: { id: string; status: string; disabled?: boolean }) {
  return (
    <ActionForm action={setTaskStatusAction} showStatus={false}>
      <input type="hidden" name="id" value={id} />
      <label className="sr-only" htmlFor={`status-${id}`}>
        Status
      </label>
      <select
        id={`status-${id}`}
        name="status"
        defaultValue={status}
        disabled={disabled}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className={cn(
          "h-7 rounded-md border border-border-strong bg-surface px-1.5 text-xs font-medium",
          status === "done" && "text-success",
          status === "in_progress" && "text-info",
          status === "cancelled" && "text-faint",
        )}
      >
        <option value="todo">To do</option>
        <option value="in_progress">In progress</option>
        <option value="done">Done</option>
        <option value="cancelled">Cancelled</option>
      </select>
    </ActionForm>
  );
}

export function CommentForm({ id }: { id: string }) {
  return (
    <ActionForm action={addCommentAction} resetOnSuccess>
      {(state) => (
        <div className="space-y-2">
          <input type="hidden" name="id" value={id} />
          <Textarea name="body" label="Add a comment" rows={2} required error={fieldError(state, "body")} />
          <SubmitButton size="sm" pendingLabel="Posting…">
            Comment
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function EditTaskForm({ task, staff, departments }: { task: { id: string; title: string; description: string | null; priority: string; dueDate: string; dueTime: string; assignedTo: string | null; department: string | null; recurrence: string }; staff: Opt[]; departments: Opt[] }) {
  return (
    <Dialog trigger="Edit" title="Edit task" size="lg">
      <ActionForm action={updateTaskAction} successMessage="Saved.">
        {(state) => (
          <div className="grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="id" value={task.id} />
            <Input label="Title" name="title" defaultValue={task.title} required wrapperClassName="sm:col-span-2" error={fieldError(state, "title")} />
            <Textarea label="Description" name="description" defaultValue={task.description ?? ""} rows={3} wrapperClassName="sm:col-span-2" />
            <Select label="Priority" name="priority" defaultValue={task.priority} options={PRIORITIES} />
            <Select label="Assignee" name="assignedTo" defaultValue={task.assignedTo ?? ""} placeholder="Unassigned" options={staff} />
            <Input label="Due date" name="dueDate" type="date" defaultValue={task.dueDate} />
            <Input label="Due time" name="dueTime" type="time" defaultValue={task.dueTime} />
            <Select label="Department" name="department" defaultValue={task.department ?? ""} placeholder="—" options={departments} />
            <Select label="Repeats" name="recurrence" defaultValue={task.recurrence} options={RECURRENCE} />
            <div className="sm:col-span-2">
              <SubmitButton pendingLabel="Saving…">Save</SubmitButton>
            </div>
          </div>
        )}
      </ActionForm>
    </Dialog>
  );
}

export function DeleteTask({ id }: { id: string }) {
  return (
    <ActionForm action={deleteTaskAction} redirectTo="/admin/tasks">
      <input type="hidden" name="id" value={id} />
      <ConfirmSubmit size="sm" variant="ghost" message="Delete this task and its subtasks?">
        Delete
      </ConfirmSubmit>
    </ActionForm>
  );
}
