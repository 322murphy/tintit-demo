"use client";

import { useState } from "react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Input } from "@/components/ui/field";
import { removeSampleData } from "./actions";

export function PurgeSampleForm() {
  const [typed, setTyped] = useState("");
  return (
    <ActionForm action={removeSampleData}>
      {(state) => (
        <div className="space-y-3">
          <Input label="Type DELETE to confirm" name="confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" error={fieldError(state, "confirm")} />
          <SubmitButton variant="danger" disabled={typed !== "DELETE"} pendingLabel="Removing…">
            Remove all sample data
          </SubmitButton>
          {state.ok && state.data?.removed ? (
            <div className="rounded-lg border border-border p-3 text-xs">
              <p className="mb-1 font-semibold">Removed</p>
              <ul className="grid gap-x-4 sm:grid-cols-2">
                {Object.entries(state.data.removed as Record<string, number>).map(([k, n]) => (
                  <li key={k} className="flex justify-between gap-2">
                    <span className="text-muted">{k}</span>
                    <span className="tabular">{n}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </ActionForm>
  );
}
