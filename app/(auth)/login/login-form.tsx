"use client";

import { useActionState, useRef } from "react";
import { loginAction } from "./actions";
import { Input } from "@/components/ui/field";
import { SubmitButton, FormStatus } from "@/components/ui/action-form";

export function LoginForm({ next, demoUsers, demoPassword }: { next?: string; demoUsers: { email: string; name: string; role: string }[]; demoPassword: string | null }) {
  const [state, action] = useActionState(loginAction, { ok: false });
  const emailRef = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <>
      <form ref={formRef} action={action} className="mt-6 space-y-4">
        <input type="hidden" name="next" value={next ?? ""} />
        <Input ref={emailRef} label="Email" name="email" type="email" autoComplete="username" required />
        <Input ref={passRef} label="Password" name="password" type="password" autoComplete="current-password" required />
        <SubmitButton className="w-full" size="lg" pendingLabel="Signing in…">
          Sign in
        </SubmitButton>
        <FormStatus state={state} />
      </form>
      {demoPassword ? (
        <div className="mt-8 rounded-xl border border-border bg-surface p-4">
          <p className="text-sm font-semibold">Demo accounts</p>
          <p className="mt-0.5 text-xs text-muted">
            Password for all: <code className="rounded bg-surface-3 px-1">{demoPassword}</code>. Each role sees different navigation and permissions.
          </p>
          <div className="mt-3 grid grid-cols-1 gap-1.5">
            {demoUsers.map((u) => (
              <button
                key={u.email}
                type="button"
                className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-left text-sm hover:border-brand hover:bg-surface-2"
                onClick={() => {
                  if (emailRef.current && passRef.current) {
                    emailRef.current.value = u.email;
                    passRef.current.value = demoPassword;
                    formRef.current?.requestSubmit();
                  }
                }}
              >
                <span className="font-medium">{u.name}</span>
                <span className="text-xs text-muted">{u.role}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}
