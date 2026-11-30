"use client";

import { useActionState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import type { ActionState } from "@/lib/action";
import type { ButtonSize, ButtonVariant } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/action-form";
import { cn } from "@/lib/utils";

type ServerAction = (prev: ActionState, form: FormData) => Promise<ActionState>;

/**
 * One-click server action (toggle, delete, retry…) with hidden fields,
 * optional confirmation, pending state and inline error/success text.
 */
export function ActionButton({
  action,
  fields,
  children,
  variant = "outline",
  size = "xs",
  confirm,
  pendingLabel,
  className,
  showMessage = false,
  redirectTo,
}: {
  action: ServerAction;
  fields?: Record<string, string | number | boolean | null | undefined>;
  children: React.ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  confirm?: string;
  pendingLabel?: string;
  className?: string;
  showMessage?: boolean;
  redirectTo?: string;
}) {
  const [state, formAction] = useActionState(action, { ok: false } as ActionState);
  const router = useRouter();
  const last = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!state.at || state.at === last.current) return;
    last.current = state.at;
    if (!state.ok) return;
    if (redirectTo) router.push(redirectTo);
    else router.refresh();
  }, [state, router, redirectTo]);
  return (
    <form
      action={formAction}
      className={cn("inline-flex flex-col items-start", className)}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {Object.entries(fields ?? {}).map(([k, v]) => (v === null || v === undefined ? null : <input key={k} type="hidden" name={k} value={String(v)} />))}
      <SubmitButton variant={variant} size={size} pendingLabel={pendingLabel}>
        {children}
      </SubmitButton>
      {state.at && !state.ok && state.error ? (
        <span role="alert" className="mt-1 max-w-xs text-xs text-danger">
          {state.error}
        </span>
      ) : null}
      {showMessage && state.at && state.ok && state.message ? (
        <span role="status" className="mt-1 max-w-xs text-xs text-success">
          {state.message}
        </span>
      ) : null}
    </form>
  );
}
