"use client";

import { useActionState, useRef, useState } from "react";
import { CheckCircle2, Clock, Loader2, MessageSquare, PenLine, ShieldCheck, Star } from "lucide-react";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { buttonClass } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Dialog } from "@/components/ui/dialog";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Textarea } from "@/components/ui/field";
import { SignaturePad } from "@/components/signature-pad";
import type { ActionState } from "@/lib/action";
import { approveEstimate, requestEstimateChanges } from "@/app/e/[token]/actions";

export type EstimateOptionDTO = {
  id: string;
  name: string;
  isRecommended: boolean;
  tier: string | null;
  technologyLabel: string | null;
  warrantyLabel: string | null;
  vlt: number | null;
  durationLabel: string;
  items: { description: string; totalCents: number; kind: string }[];
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  depositCents: number;
};

export function EstimateApproval({
  token,
  options,
  mode,
  acceptedOptionId,
  termsText,
  cancellationText,
}: {
  token: string;
  options: EstimateOptionDTO[];
  mode: "approve" | "readonly";
  acceptedOptionId: string | null;
  termsText: string;
  cancellationText: string;
}) {
  const initial = acceptedOptionId ?? options.find((o) => o.isRecommended)?.id ?? options[0]?.id ?? null;
  const [selected, setSelected] = useState<string | null>(initial);
  const [signing, setSigning] = useState(false);
  const [state, action, pending] = useActionState(approveEstimate, { ok: false } as ActionState);
  const signRef = useRef<HTMLDivElement>(null);
  const opt = options.find((o) => o.id === selected) ?? null;
  const approve = mode === "approve";

  const startSigning = () => {
    setSigning(true);
    requestAnimationFrame(() => signRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  return (
    <div>
      <div className={cn("grid gap-4", options.length >= 3 ? "md:grid-cols-3" : options.length === 2 ? "md:grid-cols-2" : "")}>
        {options.map((o) => {
          const isSel = selected === o.id;
          const Tag = approve ? "button" : "div";
          return (
            <Tag
              key={o.id}
              {...(approve ? { type: "button" as const, onClick: () => setSelected(o.id), "aria-pressed": isSel } : {})}
              className={cn(
                "relative flex flex-col rounded-2xl border bg-white p-5 text-left transition-shadow print:break-inside-avoid",
                isSel ? "border-[#121214] shadow-[0_0_0_2px_#f5c400,0_8px_24px_rgba(0,0,0,0.08)]" : "border-black/12",
                approve && "hover:border-black/40 focus-visible:outline-2 focus-visible:outline-offset-2",
                !approve && acceptedOptionId && !isSel && "opacity-60 print:hidden",
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  {o.isRecommended ? (
                    <span className="mb-2 inline-flex items-center gap-1 rounded-full bg-[#f5c400] px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-[#121214]">
                      <Star className="size-3" aria-hidden /> Recommended
                    </span>
                  ) : o.tier ? (
                    <span className="mb-2 inline-block rounded-full bg-black/5 px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-black/60">{o.tier}</span>
                  ) : null}
                  <p className="font-display text-xl font-bold uppercase leading-tight">{o.name}</p>
                  <p className="text-xs font-semibold uppercase tracking-wide text-black/50">
                    {[o.technologyLabel, o.vlt !== null ? `${o.vlt}% shade` : null].filter(Boolean).join(" · ")}
                  </p>
                </div>
                {isSel ? <CheckCircle2 className="size-6 shrink-0 text-[#121214]" aria-label={acceptedOptionId ? "Approved option" : "Selected"} /> : null}
              </div>
              <ul className="mt-4 space-y-1.5 text-sm">
                {o.items.map((i, idx) => (
                  <li key={idx} className={cn("flex justify-between gap-3", i.totalCents < 0 && "text-green-700")}>
                    <span className="text-black/70">{i.description}</span>
                    <span className="tabular shrink-0">{formatCents(i.totalCents)}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-auto pt-4">
                <dl className="space-y-1 border-t border-black/10 pt-3 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-black/55">Subtotal</dt>
                    <dd className="tabular">{formatCents(o.subtotalCents)}</dd>
                  </div>
                  {o.discountCents > 0 ? (
                    <div className="flex justify-between text-green-700">
                      <dt>Savings</dt>
                      <dd className="tabular">−{formatCents(o.discountCents)}</dd>
                    </div>
                  ) : null}
                  <div className="flex justify-between">
                    <dt className="text-black/55">Tax</dt>
                    <dd className="tabular">{formatCents(o.taxCents)}</dd>
                  </div>
                  <div className="flex items-end justify-between pt-1">
                    <dt className="font-semibold">Total</dt>
                    <dd className="tabular font-display text-3xl font-bold">{formatCents(o.totalCents)}</dd>
                  </div>
                </dl>
                <div className="mt-3 space-y-1 text-xs text-black/60">
                  <p>{o.depositCents > 0 ? <>Deposit due to book: <strong className="text-black">{formatCents(o.depositCents)}</strong></> : "No deposit required"}</p>
                  <p className="flex items-center gap-1.5">
                    <Clock className="size-3.5" aria-hidden /> {o.durationLabel}
                  </p>
                  {o.warrantyLabel ? (
                    <p className="flex items-center gap-1.5">
                      <ShieldCheck className="size-3.5" aria-hidden /> {o.warrantyLabel}
                    </p>
                  ) : null}
                </div>
              </div>
            </Tag>
          );
        })}
      </div>

      {approve ? (
        <div className="no-print">
          {!signing ? (
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <ChangeRequest token={token} />
              <button type="button" onClick={startSigning} disabled={!opt} className={buttonClass("primary", "xl")}>
                <PenLine className="size-5" aria-hidden /> Approve &amp; book{opt ? ` — ${formatCents(opt.totalCents)}` : ""}
              </button>
            </div>
          ) : (
            <div ref={signRef} className="mt-8 scroll-mt-6 rounded-2xl border border-black/12 bg-[#fafaf8] p-5 sm:p-7">
              <h2 className="font-display text-2xl font-bold uppercase">Approve your estimate</h2>
              <p className="mt-1 text-sm text-black/60">
                You&apos;re approving <strong className="text-black">{opt?.name}</strong> for <strong className="text-black">{opt ? formatCents(opt.totalCents) : "—"}</strong>
                {opt && opt.depositCents > 0 ? <> with a {formatCents(opt.depositCents)} deposit to hold your appointment</> : null}. Next, you&apos;ll pick a time.
              </p>
              <form action={action} className="mt-5 space-y-5" noValidate>
                <input type="hidden" name="token" value={token} />
                <input type="hidden" name="optionId" value={selected ?? ""} />
                <Input label="Type your full name to sign" name="signerName" required autoComplete="name" className="h-12 bg-white text-base" error={state.fieldErrors?.signerName} wrapperClassName="sm:max-w-md" />
                <div>
                  <p className="mb-1 text-sm font-medium">Draw your signature <span className="font-normal text-black/50">(optional)</span></p>
                  <SignaturePad name="signature" className="sm:max-w-md" />
                </div>
                <div className="rounded-xl border border-black/10 bg-white p-4">
                  <div className="max-h-40 space-y-3 overflow-y-auto pr-2 text-xs leading-relaxed text-black/65" tabIndex={0} aria-label="Estimate terms and cancellation policy">
                    {termsText ? (
                      <div>
                        <p className="font-semibold text-black">Estimate terms</p>
                        <p className="whitespace-pre-line">{termsText}</p>
                      </div>
                    ) : null}
                    {cancellationText ? (
                      <div>
                        <p className="font-semibold text-black">Cancellation policy</p>
                        <p className="whitespace-pre-line">{cancellationText}</p>
                      </div>
                    ) : null}
                  </div>
                  <label className="mt-3 flex cursor-pointer items-start gap-3 text-sm">
                    <input type="checkbox" name="agree" className="mt-0.5 size-5 shrink-0 accent-[#121214]" />
                    <span>I agree to the estimate terms and cancellation policy, and authorize this work at the price shown.</span>
                  </label>
                  {state.fieldErrors?.agree ? <p className="mt-1 text-xs font-medium text-danger">{state.fieldErrors.agree}</p> : null}
                </div>
                {state.error && !state.ok ? (
                  <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">
                    {state.error}
                  </p>
                ) : null}
                <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
                  <button type="button" onClick={() => setSigning(false)} className={buttonClass("ghost", "lg")}>
                    Back to options
                  </button>
                  <button type="submit" disabled={pending || !selected} className={buttonClass("primary", "xl")}>
                    {pending ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <CheckCircle2 className="size-5" aria-hidden />}
                    Approve &amp; choose a time
                  </button>
                </div>
              </form>
            </div>
          )}
          {!signing && opt ? (
            <div className="fixed inset-x-0 bottom-0 z-30 border-t border-black/10 bg-white/95 px-4 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-3 backdrop-blur sm:hidden">
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs text-black/55">{opt.name}</p>
                  <p className="tabular font-display text-2xl font-bold leading-none">{formatCents(opt.totalCents)}</p>
                </div>
                <button type="button" onClick={startSigning} className={buttonClass("primary", "lg", "h-12")}>
                  Approve &amp; book
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ChangeRequest({ token }: { token: string }) {
  return (
    <Dialog
      title="Request changes"
      description="Tell us what you'd like adjusted — different windows, film or timing. We'll send an updated estimate."
      trigger={
        <>
          <MessageSquare className="size-4" aria-hidden /> Request changes
        </>
      }
      triggerVariant="outline"
      triggerSize="lg"
    >
      {(close) => (
        <ActionForm action={requestEstimateChanges} resetOnSuccess refresh={false} onSuccess={() => setTimeout(close, 1800)}>
          <input type="hidden" name="token" value={token} />
          <Textarea label="Your message" name="message" rows={4} required placeholder="e.g. Can you quote just the front two windows in 35%?" />
          <div className="mt-4 flex justify-end">
            <SubmitButton pendingLabel="Sending…">Send to the shop</SubmitButton>
          </div>
        </ActionForm>
      )}
    </Dialog>
  );
}
