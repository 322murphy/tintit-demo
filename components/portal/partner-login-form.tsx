"use client";

import { useActionState } from "react";
import { Input } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/action-form";
import type { ActionState } from "@/lib/action";
import { partnerLogin } from "@/app/partner/actions";

export function PartnerLoginForm() {
  const [state, action] = useActionState(partnerLogin, { ok: false } as ActionState);
  return (
    <form action={action} className="space-y-4" noValidate>
      <Input label="Email" name="email" type="email" autoComplete="username" required className="h-12 text-base" />
      <Input label="Password" name="password" type="password" autoComplete="current-password" required className="h-12 text-base" />
      {state.error && !state.ok ? (
        <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      ) : null}
      <SubmitButton size="lg" className="w-full" pendingLabel="Signing in…">
        Sign in
      </SubmitButton>
    </form>
  );
}
