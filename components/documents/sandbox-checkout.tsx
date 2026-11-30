"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { CheckCircle2, CreditCard, Loader2, XCircle } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import type { ActionState } from "@/lib/action";
import { completeSandboxPayment } from "@/app/pay/sandbox/[sessionId]/actions";

export function SandboxCheckout({ sessionId, returnToken, cancelHref }: { sessionId: string; returnToken: string | null; cancelHref: string | null }) {
  const [state, action, pending] = useActionState(completeSandboxPayment, { ok: false } as ActionState);
  const [declined, setDeclined] = useState(false);
  return (
    <div className="space-y-3">
      {declined ? (
        <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-900">
          <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            <strong>Card declined (simulated).</strong> In real checkout the customer would try another card. Nothing was charged and nothing was recorded.
          </span>
        </p>
      ) : null}
      {state.error && !state.ok ? (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-900">
          {state.error}
        </p>
      ) : null}
      <form action={action}>
        <input type="hidden" name="sessionId" value={sessionId} />
        {returnToken ? <input type="hidden" name="returnToken" value={returnToken} /> : null}
        <button type="submit" disabled={pending} className={buttonClass("primary", "xl", "w-full")}>
          {pending ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <CheckCircle2 className="size-5" aria-hidden />} Complete test payment
        </button>
      </form>
      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={() => setDeclined(true)} disabled={pending} className={buttonClass("outline", "lg")}>
          <CreditCard className="size-4" aria-hidden /> Simulate declined card
        </button>
        {cancelHref ? (
          <Link href={cancelHref} className={buttonClass("ghost", "lg")}>
            Cancel
          </Link>
        ) : (
          <span />
        )}
      </div>
    </div>
  );
}
