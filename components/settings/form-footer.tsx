"use client";

import { SubmitButton } from "@/components/ui/action-form";

/** When a settings form is embedded in the onboarding wizard, saving also completes the step and moves on. */
export type Onboard = { step: string; nextHref: string };

export function FormFooter({ label = "Save changes", onboarding, disabled, children }: { label?: string; onboarding?: Onboard; disabled?: boolean; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 pt-2">
      {onboarding ? <input type="hidden" name="_onboarding" value={onboarding.step} /> : null}
      <SubmitButton pendingLabel="Saving…" disabled={disabled}>
        {onboarding ? "Save & continue" : label}
      </SubmitButton>
      {children}
    </div>
  );
}
