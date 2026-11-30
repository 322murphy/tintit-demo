import { formatInTz } from "@/lib/dates";

export type TimelineItem = { id: string; summary: string; body?: string | null; createdAt: Date; user?: string | null; type?: string };

export function ActivityTimeline({ items, timezone, empty = "No activity yet." }: { items: TimelineItem[]; timezone: string; empty?: string }) {
  if (!items.length) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ol className="relative space-y-4 border-l border-border pl-5">
      {items.map((a) => (
        <li key={a.id} className="relative">
          <span className="absolute -left-[25px] top-1.5 size-2.5 rounded-full border-2 border-surface bg-brand" aria-hidden />
          <p className="text-sm font-medium text-fg">{a.summary}</p>
          {a.body ? <p className="mt-0.5 whitespace-pre-wrap text-sm text-muted">{a.body}</p> : null}
          <p className="mt-0.5 text-xs text-faint">
            {formatInTz(a.createdAt, timezone)} · {a.user ?? "System"}
          </p>
        </li>
      ))}
    </ol>
  );
}
