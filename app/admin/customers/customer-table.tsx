"use client";

import Link from "next/link";
import { useState } from "react";
import { Tag, UserCheck, X } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/field";
import { Badge, EmptyState } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { bulkUpdateCustomers } from "./actions";

export type CustomerRow = {
  id: string;
  name: string;
  type: string;
  email: string | null;
  phone: string;
  source: string;
  tags: string[];
  ltv: string;
  balance: string | null;
  added: string;
  assignee: string | null;
};

export function CustomerTable({ rows, staff, canBulk, emptyTitle }: { rows: CustomerRow[]; staff: { id: string; name: string }[]; canBulk: boolean; emptyTitle: string }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const allChecked = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const ids = Array.from(selected);
  const hidden = ids.map((id) => <input key={id} type="hidden" name="ids[]" value={id} />);
  const clear = () => setSelected(new Set());

  if (!rows.length) return <EmptyState title={emptyTitle} description="Customers are created automatically from quotes, bookings and inquiries, or add one manually." />;

  return (
    <div>
      {canBulk && ids.length > 0 ? (
        <div className="sticky top-14 z-20 mb-3 flex flex-wrap items-end gap-3 rounded-xl border border-brand/40 bg-surface p-3 shadow-lg" role="region" aria-label="Bulk actions">
          <p className="flex items-center gap-2 self-center text-sm font-semibold">
            {ids.length} selected
            <button type="button" onClick={clear} className="rounded p-0.5 text-muted hover:text-fg" aria-label="Clear selection">
              <X className="size-4" />
            </button>
          </p>
          <ActionForm action={bulkUpdateCustomers} onSuccess={clear} className="flex items-end gap-2" showStatus>
            {hidden}
            <input type="hidden" name="op" value="tag" />
            <label className="text-xs text-muted">
              <span className="mb-1 block">Add tag</span>
              <input name="tag" required placeholder="e.g. vip" className={cn(inputClass, "h-8 w-36 py-1")} />
            </label>
            <SubmitButton size="sm" variant="outline">
              <Tag className="size-4" aria-hidden /> Tag
            </SubmitButton>
          </ActionForm>
          <ActionForm action={bulkUpdateCustomers} onSuccess={clear} className="flex items-end gap-2">
            {hidden}
            <input type="hidden" name="op" value="untag" />
            <label className="text-xs text-muted">
              <span className="mb-1 block">Remove tag</span>
              <input name="tag" required placeholder="tag" className={cn(inputClass, "h-8 w-28 py-1")} />
            </label>
            <SubmitButton size="sm" variant="ghost">
              Remove
            </SubmitButton>
          </ActionForm>
          <ActionForm action={bulkUpdateCustomers} onSuccess={clear} className="flex items-end gap-2">
            {hidden}
            <input type="hidden" name="op" value="assign" />
            <label className="text-xs text-muted">
              <span className="mb-1 block">Assign to rep</span>
              <select name="assignedTo" className={cn(inputClass, "h-8 w-44 py-1")} defaultValue="">
                <option value="">Unassigned</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <SubmitButton size="sm" variant="outline">
              <UserCheck className="size-4" aria-hidden /> Assign
            </SubmitButton>
          </ActionForm>
        </div>
      ) : null}
      <div className="overflow-x-auto rounded-xl border border-border bg-surface scroll-thin">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead className="border-b border-border bg-surface-2 text-xs uppercase tracking-wide text-muted">
            <tr>
              {canBulk ? (
                <th scope="col" className="w-10 px-4 py-2.5">
                  <input type="checkbox" aria-label="Select all on this page" checked={allChecked} onChange={() => setSelected(allChecked ? new Set() : new Set(rows.map((r) => r.id)))} className="size-4 accent-[var(--brand)]" />
                </th>
              ) : null}
              <th scope="col" className="px-4 py-2.5 font-medium">Customer</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Type</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Contact</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Source / rep</th>
              <th scope="col" className="px-4 py-2.5 text-right font-medium">Lifetime value</th>
              <th scope="col" className="px-4 py-2.5 text-right font-medium">Balance</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Added</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r) => (
              <tr key={r.id} className={cn("align-middle hover:bg-surface-2", selected.has(r.id) && "bg-brand/5")}>
                {canBulk ? (
                  <td className="px-4 py-3">
                    <input type="checkbox" aria-label={`Select ${r.name}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} className="size-4 accent-[var(--brand)]" />
                  </td>
                ) : null}
                <td className="px-4 py-3">
                  <Link href={`/admin/customers/${r.id}`} className="font-medium text-fg hover:underline">
                    {r.name}
                  </Link>
                  {r.tags.length ? (
                    <span className="mt-1 flex flex-wrap gap-1">
                      {r.tags.slice(0, 4).map((t) => (
                        <Link key={t} href={`/admin/customers?tag=${encodeURIComponent(t)}`} className="rounded-full bg-surface-3 px-1.5 text-[11px] text-muted hover:text-fg">
                          {t}
                        </Link>
                      ))}
                    </span>
                  ) : null}
                </td>
                <td className="px-4 py-3">
                  <Badge>{r.type}</Badge>
                </td>
                <td className="px-4 py-3 text-xs text-muted">
                  <div>{r.email ?? "—"}</div>
                  <div>{r.phone || "—"}</div>
                </td>
                <td className="px-4 py-3 text-xs text-muted">
                  <div>{r.source}</div>
                  <div className="text-faint">{r.assignee ?? "Unassigned"}</div>
                </td>
                <td className="tabular px-4 py-3 text-right">{r.ltv}</td>
                <td className="tabular px-4 py-3 text-right">{r.balance ? <span className="font-medium text-warning">{r.balance}</span> : <span className="text-faint">—</span>}</td>
                <td className="px-4 py-3 text-xs text-muted">{r.added}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
