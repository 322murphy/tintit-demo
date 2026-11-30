"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { buttonClass, type ButtonSize, type ButtonVariant } from "@/components/ui/button";

export function CopyButton({ text, label = "Copy", variant = "outline", size = "sm" }: { text: string; label?: string; variant?: ButtonVariant; size?: ButtonSize }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <button
      type="button"
      className={buttonClass(variant, size)}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setFailed(false);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          setFailed(true);
        }
      }}
      aria-live="polite"
    >
      {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
      {copied ? "Copied" : failed ? "Select & copy manually" : label}
    </button>
  );
}

/** Read-only input + copy button for links and one-time secrets. */
export function CopyField({ value, label }: { value: string; label?: string }) {
  return (
    <div>
      {label ? <p className="mb-1 text-sm font-medium text-fg">{label}</p> : null}
      <div className="flex gap-2">
        <input readOnly value={value} onFocus={(e) => e.currentTarget.select()} aria-label={label ?? "Value"} className="block w-full min-w-0 rounded-lg border border-border-strong bg-surface-2 px-3 py-2 font-mono text-xs text-fg" />
        <CopyButton text={value} />
      </div>
    </div>
  );
}
