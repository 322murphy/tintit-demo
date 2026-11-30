"use client";

import { useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import type { ActionState } from "@/lib/action";
import { buttonClass, type ButtonSize, type ButtonVariant } from "./button";
import { cn } from "@/lib/utils";

type ServerAction = (prev: ActionState, form: FormData) => Promise<ActionState>;

/**
 * Progressive-enhancement form for server actions. Shows pending, error and
 * success states; optional redirect or refresh on success.
 */
export function ActionForm({
  action,
  children,
  className,
  successMessage,
  resetOnSuccess,
  redirectTo,
  refresh = true,
  onSuccess,
  id,
  showStatus = true,
}: {
  action: ServerAction;
  children: React.ReactNode | ((state: ActionState) => React.ReactNode);
  className?: string;
  successMessage?: string;
  resetOnSuccess?: boolean;
  redirectTo?: string | ((state: ActionState) => string | undefined);
  refresh?: boolean;
  onSuccess?: (state: ActionState) => void;
  id?: string;
  showStatus?: boolean;
}) {
  const [state, formAction] = useActionState(action, { ok: false } as ActionState);
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const lastAt = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!state.at || state.at === lastAt.current) return;
    lastAt.current = state.at;
    if (!state.ok) return;
    if (resetOnSuccess) formRef.current?.reset();
    onSuccess?.(state);
    const dest = typeof redirectTo === "function" ? redirectTo(state) : redirectTo;
    if (dest) router.push(dest);
    else if (refresh) router.refresh();
  }, [state, resetOnSuccess, redirectTo, refresh, router, onSuccess]);

  return (
    <form ref={formRef} action={formAction} className={className} id={id} noValidate>
      {typeof children === "function" ? children(state) : children}
      {showStatus ? <FormStatus state={state} successMessage={successMessage} /> : null}
    </form>
  );
}

export function FormStatus({ state, successMessage }: { state: ActionState; successMessage?: string }) {
  if (!state.at) return null;
  if (!state.ok && state.error)
    return (
      <p role="alert" className="mt-3 flex items-start gap-2 rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">
        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
        {state.error}
      </p>
    );
  if (state.ok && (state.message || successMessage))
    return (
      <p role="status" className="mt-3 flex items-start gap-2 rounded-lg bg-success-bg px-3 py-2 text-sm text-success">
        <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
        {state.message ?? successMessage}
      </p>
    );
  return null;
}

export function SubmitButton({
  children,
  variant = "primary",
  size = "md",
  className,
  pendingLabel,
  name,
  value,
  disabled,
  formAction,
}: {
  children: React.ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  pendingLabel?: string;
  name?: string;
  value?: string;
  disabled?: boolean;
  formAction?: (fd: FormData) => void;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" name={name} value={value} disabled={pending || disabled} formAction={formAction} className={cn(buttonClass(variant, size), className)} aria-busy={pending}>
      {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
      {pending && pendingLabel ? pendingLabel : children}
    </button>
  );
}

export function fieldError(state: ActionState, name: string) {
  return state.fieldErrors?.[name];
}
