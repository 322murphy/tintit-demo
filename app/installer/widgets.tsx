"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Camera, CheckCircle2, Loader2, ScanLine, X } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Input, Select, Textarea, inputClass } from "@/components/ui/field";
import { DraftScope, clearDraft } from "@/components/ops/draft-scope";
import { cn } from "@/lib/utils";
import { claimJobAction, recordUsageAction, transitionJobAction } from "@/app/admin/jobs/actions";
import { lookupRollAction, reportIssueAction, requestMaterialsAction, type RollLookup } from "./actions";

export function ClaimButton({ jobId }: { jobId: string }) {
  return (
    <ActionForm action={claimJobAction}>
      <input type="hidden" name="jobId" value={jobId} />
      <SubmitButton size="lg" className="w-full" pendingLabel="Claiming…">
        Claim this job
      </SubmitButton>
    </ActionForm>
  );
}

const STEP_STYLE: Record<string, string> = {
  quality_inspection: "bg-info text-white",
  installation: "bg-brand text-brand-ink",
};

export function StepButtons({ jobId, steps }: { jobId: string; steps: { value: string; label: string }[] }) {
  return (
    <ActionForm action={transitionJobAction}>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="jobId" value={jobId} />
          <div className="grid gap-3 sm:grid-cols-2">
            {steps.map((s) => (
              <SubmitButton key={s.value} name="to" value={s.value} size="xl" className={cn("h-16 w-full text-lg", STEP_STYLE[s.value])} variant={STEP_STYLE[s.value] ? "primary" : "secondary"}>
                {s.label}
              </SubmitButton>
            ))}
          </div>
          {state.at && !state.ok && state.error ? <p className="rounded-xl bg-danger-bg px-4 py-3 text-base text-danger">{state.error}</p> : null}
        </div>
      )}
    </ActionForm>
  );
}

type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };

function CameraScanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onCodeRef = useRef(onCode);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    onCodeRef.current = onCode;
  }, [onCode]);
  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    let stopped = false;
    (async () => {
      try {
        const Ctor = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
        if (!Ctor) throw new Error("Camera scanning isn't supported on this device. Type or use a handheld scanner.");
        const detector = new Ctor({ formats: ["qr_code", "code_128", "code_39", "ean_13", "upc_a", "data_matrix"] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (stopped || !videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        const tick = async () => {
          if (stopped || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes[0]?.rawValue) {
              onCodeRef.current(codes[0].rawValue.trim());
              return;
            }
          } catch {
            // frame not ready
          }
          timer = window.setTimeout(tick, 250);
        };
        tick();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not open the camera.");
      }
    })();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black" role="dialog" aria-modal="true" aria-label="Scan roll label">
      <div className="flex items-center justify-between p-4 text-white">
        <p className="text-lg font-semibold">Point the camera at the roll label</p>
        <button type="button" onClick={onClose} className="inline-flex h-12 items-center gap-2 rounded-lg bg-white/10 px-4 font-semibold" aria-label="Close scanner">
          <X className="size-5" /> Close
        </button>
      </div>
      {error ? <p className="m-4 rounded-xl bg-danger-bg p-4 text-base text-danger">{error}</p> : <video ref={videoRef} className="mx-auto w-full max-w-2xl flex-1 object-contain" playsInline muted />}
    </div>
  );
}

/** Roll scan (keyboard-wedge scanner, typing, or camera) → quantity + waste → job usage. */
export function RollUsage({ jobId, items }: { jobId: string; items: { value: string; label: string }[] }) {
  const [code, setCode] = useState("");
  const [result, setResult] = useState<RollLookup | null>(null);
  const [camera, setCamera] = useState(false);
  const [canCamera, setCanCamera] = useState(false);
  const [mode, setMode] = useState<"roll" | "item">("roll");
  const [pending, start] = useTransition();
  const draftKey = `installer-usage-${jobId}`;

  useEffect(() => setCanCamera("BarcodeDetector" in window && Boolean(navigator.mediaDevices?.getUserMedia)), []);

  const lookup = (value: string) => {
    const v = value.trim();
    if (!v) return;
    setCode(v);
    start(async () => setResult(await lookupRollAction(v, jobId)));
  };

  return (
    <div className="space-y-4">
      <div className="flex gap-1 rounded-xl bg-surface-2 p-1" role="group" aria-label="Material type">
        <button type="button" onClick={() => setMode("roll")} aria-pressed={mode === "roll"} className={cn("h-12 flex-1 rounded-lg text-base font-semibold", mode === "roll" ? "bg-surface shadow" : "text-muted")}>
          Film roll
        </button>
        <button type="button" onClick={() => setMode("item")} aria-pressed={mode === "item"} className={cn("h-12 flex-1 rounded-lg text-base font-semibold", mode === "item" ? "bg-surface shadow" : "text-muted")}>
          Other material
        </button>
      </div>
      {mode === "roll" ? (
        <div className="space-y-2">
          <label htmlFor="roll-code" className="block text-sm font-semibold">
            Scan or type the roll code
          </label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <ScanLine className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-faint" aria-hidden />
              <input
                id="roll-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    lookup(code);
                  }
                }}
                autoComplete="off"
                autoCapitalize="characters"
                placeholder="R-104"
                className={cn(inputClass, "h-14 pl-10 font-mono text-lg uppercase")}
              />
            </div>
            <button type="button" onClick={() => lookup(code)} className="h-14 rounded-lg bg-surface-3 px-5 text-base font-semibold hover:bg-border" disabled={pending}>
              {pending ? <Loader2 className="size-5 animate-spin" aria-label="Looking up" /> : "Find"}
            </button>
            {canCamera ? (
              <button type="button" onClick={() => setCamera(true)} className="inline-flex h-14 items-center gap-2 rounded-lg border border-border-strong px-4 text-base font-semibold" aria-label="Scan with camera">
                <Camera className="size-5" aria-hidden />
              </button>
            ) : null}
          </div>
          {result && !result.ok ? <p className="rounded-xl bg-danger-bg px-4 py-3 text-base text-danger">{result.error}</p> : null}
          {result?.ok ? (
            <div className={cn("rounded-xl border-2 p-4", result.roll.matchesJob ? "border-success bg-success-bg" : "border-warning bg-warning-bg")}>
              <p className="flex items-center gap-2 text-lg font-bold">
                <CheckCircle2 className="size-5" aria-hidden /> {result.roll.code} · {result.roll.film ?? result.roll.item}
              </p>
              <p className="text-base">
                {result.roll.widthIn}&quot; wide · <strong>{result.roll.remainingFt.toFixed(1)} ft left</strong>
                {result.roll.lotNumber ? ` · Lot ${result.roll.lotNumber}` : ""}
              </p>
              {!result.roll.matchesJob ? <p className="mt-1 text-sm font-semibold text-warning">This isn&apos;t the film on the job sheet — double-check before cutting.</p> : null}
            </div>
          ) : null}
        </div>
      ) : null}
      {(mode === "roll" && result?.ok) || mode === "item" ? (
        <ActionForm
          action={recordUsageAction}
          resetOnSuccess
          onSuccess={() => {
            clearDraft(draftKey);
            setResult(null);
            setCode("");
          }}
        >
          {(state) => (
            <DraftScope storageKey={draftKey} className="space-y-3">
              <input type="hidden" name="jobId" value={jobId} />
              {mode === "roll" && result?.ok ? <input type="hidden" name="rollId" value={result.roll.id} /> : null}
              {mode === "item" ? <Select name="itemId" label="Material" placeholder="Choose…" options={items} className="h-14 text-base" error={fieldError(state, "itemId")} /> : null}
              <div className="grid grid-cols-2 gap-3">
                <Input name="quantity" type="number" inputMode="decimal" step="0.1" min="0" label={mode === "roll" ? "Used (ft)" : "Quantity"} required className="h-14 text-lg" error={fieldError(state, "quantity")} />
                <Input name="waste" type="number" inputMode="decimal" step="0.1" min="0" label={mode === "roll" ? "Waste (ft)" : "Waste"} defaultValue="0" className="h-14 text-lg" error={fieldError(state, "waste")} />
              </div>
              <SubmitButton size="xl" className="h-16 w-full text-lg" pendingLabel="Saving…">
                Record usage
              </SubmitButton>
            </DraftScope>
          )}
        </ActionForm>
      ) : null}
      {camera ? (
        <CameraScanner
          onCode={(c) => {
            setCamera(false);
            lookup(c);
          }}
          onClose={() => setCamera(false)}
        />
      ) : null}
    </div>
  );
}

export function IssueForm({ jobId }: { jobId: string }) {
  const key = `installer-issue-${jobId}`;
  return (
    <ActionForm action={reportIssueAction} resetOnSuccess onSuccess={() => clearDraft(key)}>
      {(state) => (
        <DraftScope storageKey={key} className="space-y-3">
          <input type="hidden" name="jobId" value={jobId} />
          <Textarea name="description" label="What's wrong?" rows={3} required placeholder="Chip in windshield found during prep; door panel clip broke…" className="text-base" error={fieldError(state, "description")} />
          <Select name="severity" label="Severity" defaultValue="normal" className="h-12 text-base" options={[{ value: "normal", label: "Normal" }, { value: "high", label: "High — slows the job" }, { value: "urgent", label: "Urgent — job is blocked" }]} />
          <SubmitButton size="xl" variant="danger" className="h-14 w-full" pendingLabel="Sending…">
            Report issue to manager
          </SubmitButton>
        </DraftScope>
      )}
    </ActionForm>
  );
}

export function MaterialRequestForm({ jobId }: { jobId: string }) {
  const key = `installer-material-${jobId}`;
  return (
    <ActionForm action={requestMaterialsAction} resetOnSuccess onSuccess={() => clearDraft(key)}>
      {(state) => (
        <DraftScope storageKey={key} className="space-y-3">
          <input type="hidden" name="jobId" value={jobId} />
          <Textarea name="items" label="What do you need?" rows={3} required placeholder={'e.g. New 60" ceramic 20% roll, box of blades'} className="text-base" error={fieldError(state, "items")} />
          <Select name="urgency" label="Needed" defaultValue="normal" className="h-12 text-base" options={[{ value: "normal", label: "Today" }, { value: "high", label: "Within the hour" }, { value: "urgent", label: "Now — job is waiting" }]} />
          <SubmitButton size="xl" variant="secondary" className="h-14 w-full" pendingLabel="Sending…">
            Request materials
          </SubmitButton>
        </DraftScope>
      )}
    </ActionForm>
  );
}
