"use client";

import { useActionState } from "react";
import Link from "next/link";
import { FlaskConical, Mail } from "lucide-react";
import { Input } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/action-form";
import type { ActionState } from "@/lib/action";
import { requestPortalLink } from "@/app/portal/login/actions";

export function PortalLoginForm({ expired }: { expired: boolean }) {
  const [state, action] = useActionState(requestPortalLink, { ok: false } as ActionState);
  const demoLink = state.ok ? (state.data?.demoLink as string | undefined) : undefined;
  return (
    <div className="space-y-4">
      {expired && !state.at ? <p className="rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning">That sign-in link has expired or was already used. Request a new one below.</p> : null}
      {state.ok ? (
        <div role="status" className="flex items-start gap-3 rounded-xl bg-success-bg px-4 py-3 text-sm text-success">
          <Mail className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>{state.message}</p>
        </div>
      ) : null}
      {demoLink ? (
        <div className="rounded-xl border-2 border-dashed border-amber-500 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="flex items-center gap-2 font-semibold">
            <FlaskConical className="size-4" aria-hidden /> Demo mode — email isn&apos;t configured, so here is your link
          </p>
          <Link href={demoLink} className="mt-2 inline-block break-all font-semibold underline">
            Sign in to the customer portal →
          </Link>
        </div>
      ) : null}
      <form action={action} className="space-y-4" noValidate>
        <Input label="Email address" name="email" type="email" autoComplete="email" inputMode="email" required error={state.fieldErrors?.email} className="h-12 text-base" />
        {state.error && !state.ok ? (
          <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">
            {state.error}
          </p>
        ) : null}
        <SubmitButton size="lg" className="w-full" pendingLabel="Sending…">
          Email me a sign-in link
        </SubmitButton>
      </form>
    </div>
  );
}
