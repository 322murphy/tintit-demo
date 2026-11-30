"use client";

/**
 * Conversion tracking. Pushes to window.dataLayer (GTM/GA4 pick it up when the
 * visitor has consented and IDs are configured). Never send names, emails,
 * phone numbers or free text — only event names and coarse parameters.
 */
export type ConversionEvent =
  | "phone_click"
  | "quote_started"
  | "quote_completed"
  | "lead_submitted"
  | "appointment_started"
  | "appointment_confirmed"
  | "deposit_paid"
  | "purchase_completed"
  | "visualizer_to_quote";

const ONCE_PER_SESSION: ConversionEvent[] = ["quote_started", "appointment_started"];

export function track(event: ConversionEvent, params: Record<string, string | number> = {}, dedupeKey?: string) {
  if (typeof window === "undefined") return;
  const key = `tt_evt_${event}_${dedupeKey ?? ""}`;
  try {
    if ((ONCE_PER_SESSION.includes(event) || dedupeKey) && sessionStorage.getItem(key)) return;
    if (ONCE_PER_SESSION.includes(event) || dedupeKey) sessionStorage.setItem(key, "1");
  } catch {
    // storage unavailable (private mode) — still record the event
  }
  const w = window as unknown as { dataLayer?: unknown[] };
  w.dataLayer = w.dataLayer ?? [];
  w.dataLayer.push({ event, ...params });
}

/** Captures UTM/referral parameters on first landing so lead forms can attribute the source. */
export function captureAttribution() {
  if (typeof window === "undefined") return {};
  const url = new URL(window.location.href);
  const keys = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "ref"];
  try {
    const stored = JSON.parse(sessionStorage.getItem("tt_attr") ?? "{}") as Record<string, string>;
    let changed = false;
    for (const k of keys) {
      const v = url.searchParams.get(k);
      if (v && !stored[k]) {
        stored[k] = v.slice(0, 120);
        changed = true;
      }
    }
    if (!stored.landing) {
      stored.landing = url.pathname;
      changed = true;
    }
    if (changed) sessionStorage.setItem("tt_attr", JSON.stringify(stored));
    return stored;
  } catch {
    return {};
  }
}
