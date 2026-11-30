"use client";

import Link from "next/link";
import { useState } from "react";
import { Merge } from "lucide-react";
import { ActionForm } from "@/components/ui/action-form";
import { ConfirmSubmitButton } from "@/components/crm/confirm-submit";
import { cn } from "@/lib/utils";
import { mergeCustomerGroup } from "../actions";

type Member = { id: string; name: string; email: string | null; phone: string; created: string; source: string | null; stats: string };

export function MergeGroupForm({ members }: { members: Member[] }) {
  const [keep, setKeep] = useState(members[0]?.id ?? "");
  const kept = members.find((m) => m.id === keep);
  return (
    <ActionForm action={mergeCustomerGroup} className="px-4 pb-4 sm:px-5">
      {members.map((m) => (
        <input key={m.id} type="hidden" name="memberIds[]" value={m.id} />
      ))}
      <fieldset>
        <legend className="sr-only">Choose the record to keep</legend>
        <div className="divide-y divide-border">
          {members.map((m) => (
            <label key={m.id} className={cn("flex cursor-pointer flex-wrap items-start gap-3 py-3", keep === m.id && "bg-brand/5")}>
              <input type="radio" name="targetId" value={m.id} checked={keep === m.id} onChange={() => setKeep(m.id)} className="mt-1 size-4 accent-[var(--brand)]" />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <Link href={`/admin/customers/${m.id}`} className="font-medium text-fg hover:underline" target="_blank">
                    {m.name}
                  </Link>
                  {keep === m.id ? <span className="rounded-full bg-success-bg px-2 text-xs font-medium text-success">Keep</span> : <span className="rounded-full bg-surface-3 px-2 text-xs text-muted">Merge into kept record</span>}
                </span>
                <span className="mt-0.5 block text-xs text-muted">{[m.email, m.phone].filter(Boolean).join(" · ") || "No contact details"}</span>
                <span className="block text-xs text-faint">
                  Added {m.created}
                  {m.source ? ` via ${m.source}` : ""} · {m.stats}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <ConfirmSubmitButton
          size="sm"
          variant="primary"
          pendingLabel="Merging…"
          message={`Merge ${members.length - 1} record${members.length === 2 ? "" : "s"} into ${kept?.name ?? "the selected record"}? All history moves to the kept record and this cannot be undone.`}
        >
          <Merge className="size-4" aria-hidden /> Merge {members.length - 1} into {kept?.name ?? "selected"}
        </ConfirmSubmitButton>
        <ConfirmHint count={members.length - 1} />
      </div>
    </ActionForm>
  );
}

function ConfirmHint({ count }: { count: number }) {
  return <p className="text-xs text-muted">This cannot be undone. {count === 1 ? "The other record" : `The other ${count} records`} will be archived and all history moved.</p>;
}
