"use client";

import { useEffect, useRef } from "react";

type Saved = Record<string, string | string[]>;

function fields(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input[name], textarea[name], select[name]")).filter(
    (el) => !(el instanceof HTMLInputElement) || !["hidden", "file", "submit", "button", "password"].includes(el.type),
  );
}

/**
 * Keeps unsent form input in sessionStorage so an accidental refresh on a
 * workshop tablet doesn't lose it. Works with uncontrolled inputs only.
 */
export function DraftScope({ storageKey, children, className }: { storageKey: string; children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    let saved: Saved = {};
    try {
      saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "{}") as Saved;
    } catch {
      return;
    }
    for (const el of fields(root)) {
      const v = saved[el.name];
      if (v === undefined) continue;
      if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) el.checked = Array.isArray(v) ? v.includes(el.value) : v === el.value;
      else if (typeof v === "string") el.value = v;
    }
  }, [storageKey]);

  const save = () => {
    const root = ref.current;
    if (!root) return;
    const out: Saved = {};
    for (const el of fields(root)) {
      if (el instanceof HTMLInputElement && el.type === "checkbox") {
        const arr = (out[el.name] as string[] | undefined) ?? [];
        if (el.checked) arr.push(el.value);
        out[el.name] = arr;
      } else if (el instanceof HTMLInputElement && el.type === "radio") {
        if (el.checked) out[el.name] = el.value;
      } else out[el.name] = el.value;
    }
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(out));
    } catch {
      // Storage full or disabled: drafts are best-effort.
    }
  };

  return (
    <div ref={ref} onInput={save} onChange={save} className={className}>
      {children}
    </div>
  );
}

export function clearDraft(storageKey: string) {
  try {
    sessionStorage.removeItem(storageKey);
  } catch {
    // ignore
  }
}
