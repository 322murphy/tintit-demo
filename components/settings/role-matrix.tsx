"use client";

import { useState } from "react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/field";
import { ACTIONS, MODULES } from "@/lib/auth/permissions";
import { createRole, saveRolePermissions } from "@/app/admin/settings/roles/actions";

type Role = { id: string; key: string; name: string; description: string | null; permissions: string[]; allLocations: boolean; isSystem: boolean };

const ACTION_LABELS: Record<string, string> = { view: "View", create: "Create", update: "Edit", delete: "Delete", export: "Export", approve: "Approve" };

export function RoleMatrix({ role, disabled }: { role: Role; disabled?: boolean }) {
  const locked = role.key === "owner" || role.permissions.includes("*");
  const [perms, setPerms] = useState<Set<string>>(new Set(locked ? Object.keys(MODULES).flatMap((m) => ACTIONS.map((a) => `${m}.${a}`)) : role.permissions));
  const toggle = (p: string, on: boolean) => {
    const next = new Set(perms);
    if (on) next.add(p);
    else next.delete(p);
    setPerms(next);
  };
  const setRow = (m: string, on: boolean) => {
    const next = new Set(perms);
    for (const a of ACTIONS) (on ? next.add(`${m}.${a}`) : next.delete(`${m}.${a}`));
    setPerms(next);
  };
  const ro = disabled || locked;
  return (
    <ActionForm action={saveRolePermissions} successMessage="Saved.">
      {(state) => (
        <div className="space-y-4">
          <input type="hidden" name="id" value={role.id} />
          {Array.from(perms).map((p) => (
            <input key={p} type="hidden" name="perm[]" value={p} />
          ))}
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Role name" name="name" defaultValue={role.name} disabled={ro} error={fieldError(state, "name")} />
            <Textarea label="Description" name="description" rows={1} defaultValue={role.description ?? ""} disabled={ro} className="min-h-[40px]" />
          </div>
          <Checkbox name="allLocations" label="Access to all locations" hint="Otherwise limited to the locations assigned to each user in Employees" defaultChecked={role.allLocations} disabled={ro} />
          <div className="overflow-x-auto rounded-lg border border-border scroll-thin">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-surface-2 text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-3 py-2 text-left font-medium">
                    Module
                  </th>
                  {ACTIONS.map((a) => (
                    <th key={a} scope="col" className="px-2 py-2 text-center font-medium">
                      {ACTION_LABELS[a]}
                    </th>
                  ))}
                  <th scope="col" className="px-2 py-2 text-center font-medium">
                    Row
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {Object.entries(MODULES).map(([m, label]) => {
                  const all = ACTIONS.every((a) => perms.has(`${m}.${a}`));
                  return (
                    <tr key={m} className="hover:bg-surface-2/60">
                      <th scope="row" className="px-3 py-1.5 text-left font-medium">
                        {label}
                      </th>
                      {ACTIONS.map((a) => {
                        const p = `${m}.${a}`;
                        return (
                          <td key={a} className="px-2 py-1.5 text-center">
                            <input type="checkbox" aria-label={`${label}: ${ACTION_LABELS[a]}`} checked={perms.has(p)} disabled={ro} onChange={(e) => toggle(p, e.target.checked)} className="size-4 accent-[var(--brand)]" />
                          </td>
                        );
                      })}
                      <td className="px-2 py-1.5 text-center">
                        <button type="button" disabled={ro} onClick={() => setRow(m, !all)} className="rounded px-1.5 text-xs text-muted hover:bg-surface-3 hover:text-fg disabled:opacity-40">
                          {all ? "None" : "All"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {locked ? <p className="text-sm text-muted">The owner role always has every permission (“*”) and cannot be restricted.</p> : null}
          {!ro ? (
            <div className="flex flex-wrap items-center gap-3">
              <SubmitButton pendingLabel="Saving…">Save role</SubmitButton>
              <span className="text-xs text-muted">{perms.size} permission{perms.size === 1 ? "" : "s"} selected · granting any action also grants View</span>
            </div>
          ) : null}
        </div>
      )}
    </ActionForm>
  );
}

export function NewRoleForm({ roles }: { roles: { id: string; name: string }[] }) {
  return (
    <ActionForm action={createRole} successMessage="Created." redirectTo={(s) => (s.data?.id ? `/admin/settings/roles?role=${String(s.data.id)}` : undefined)}>
      {(state) => (
        <div className="space-y-3">
          <Input label="Role name" name="name" required error={fieldError(state, "name")} />
          <Input label="Key" name="key" hint="Optional — generated from the name" error={fieldError(state, "key")} />
          <Textarea label="Description" name="description" rows={2} />
          <Select label="Start from" name="copyFrom" placeholder="No permissions" options={roles.map((r) => ({ value: r.id, label: `Copy of ${r.name}` }))} />
          <Checkbox name="allLocations" label="Access to all locations" />
          <SubmitButton>Create role</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}
