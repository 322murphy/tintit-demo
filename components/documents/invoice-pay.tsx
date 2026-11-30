"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CreditCard, Loader2, Lock } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { formatCents, centsToDollarsString } from "@/lib/money";
import type { ActionState } from "@/lib/action";
import { startInvoicePayment } from "@/app/i/[token]/actions";

export function InvoicePay({ token, balanceCents, allowPartial, sandbox }: { token: string; balanceCents: number; allowPartial: boolean; sandbox: boolean }) {
  const [state, action, pending] = useActionState(startInvoicePayment, { ok: false } as ActionState);
  const [partial, setPartial] = useState(false);
  return (
    <form action={action} className="rounded-2xl border border-black/12 bg-[#fafaf8] p-5" noValidate>
      <input type="hidden" name="token" value={token} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-black/45">Balance due</p>
          <p className="tabular font-display text-4xl font-bold">{formatCents(balanceCents)}</p>
        </div>
        {allowPartial ? (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={partial} onChange={(e) => setPartial(e.target.checked)} className="size-4 accent-[#121214]" /> Pay a different amount
          </label>
        ) : null}
      </div>
      {partial ? (
        <div className="mt-3">
          <label htmlFor="amount" className="mb-1 block text-sm font-medium">
            Amount (min $1.00)
          </label>
          <div className="relative max-w-48">
            <span className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-black/50">$</span>
            <input id="amount" name="amount" inputMode="decimal" defaultValue={centsToDollarsString(balanceCents)} className="h-12 w-full rounded-lg border border-black/20 bg-white pl-7 pr-3 text-base tabular focus:border-black focus:outline-none focus:ring-2 focus:ring-[#f5c400]/60" aria-invalid={state.fieldErrors?.amount ? true : undefined} />
          </div>
          {state.fieldErrors?.amount ? <p className="mt-1 text-xs font-medium text-danger">{state.fieldErrors.amount}</p> : null}
        </div>
      ) : null}
      {state.error && !state.ok ? (
        <p role="alert" className="mt-3 rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className={buttonClass("primary", "xl", "mt-4 w-full")}>
        {pending ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <CreditCard className="size-5" aria-hidden />} {partial ? "Continue to payment" : `Pay ${formatCents(balanceCents)}`}
      </button>
      <p className="mt-2 flex items-center justify-center gap-1.5 text-xs text-black/50">
        <Lock className="size-3" aria-hidden /> {sandbox ? "Demo sandbox — no real card is charged." : "Secure checkout by Stripe. We never see your card number."}
      </p>
    </form>
  );
}

/** Waits for the verified webhook to land: refreshes server data every 3s for ~30s. */
export function CheckoutConfirming() {
  const router = useRouter();
  const [tries, setTries] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (tries >= 10) return;
    timer.current = setTimeout(() => {
      router.refresh();
      setTries((t) => t + 1);
    }, 3000);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [tries, router]);
  const gaveUp = tries >= 10;
  return (
    <div role="status" aria-live="polite" className="flex items-start gap-3 rounded-xl border border-blue-600/20 bg-blue-50 px-4 py-3 text-blue-900">
      {gaveUp ? null : <Loader2 className="mt-0.5 size-5 shrink-0 animate-spin" aria-hidden />}
      <div>
        <p className="font-semibold">{gaveUp ? "Still confirming your payment" : "Payment received by the processor — confirming…"}</p>
        <p className="mt-0.5 text-sm opacity-90">
          {gaveUp ? "This can take a minute. You'll get a receipt as soon as it's confirmed — you can safely close this page or refresh later." : "We only mark an invoice paid after the payment processor confirms it. This usually takes a few seconds."}
        </p>
        {gaveUp ? (
          <button type="button" onClick={() => setTries(0)} className="mt-2 text-sm font-semibold underline">
            Check again
          </button>
        ) : null}
      </div>
    </div>
  );
}
