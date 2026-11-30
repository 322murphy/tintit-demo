"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";

export function CopyField({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => setCanShare(typeof navigator.share === "function"), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  const share = async () => {
    try {
      await navigator.share({ title: "Window tint quote", url: value });
    } catch {
      // dismissed
    }
  };
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <input readOnly value={value} aria-label="Your referral link" onFocus={(e) => e.currentTarget.select()} className="h-11 min-w-0 flex-1 rounded-lg border border-white/15 bg-white/5 px-3 font-mono text-sm text-white" />
      <div className="flex gap-2">
        <button type="button" onClick={copy} className="inline-flex h-11 items-center gap-1.5 rounded-lg bg-[#f5c400] px-4 text-sm font-semibold text-[#121214]">
          {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copied ? "Copied" : "Copy link"}
        </button>
        {canShare ? (
          <button type="button" onClick={share} className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-white/20 px-4 text-sm font-semibold">
            <Share2 className="size-4" aria-hidden /> Share
          </button>
        ) : null}
      </div>
    </div>
  );
}
