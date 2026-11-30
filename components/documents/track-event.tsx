"use client";

import { useEffect } from "react";
import { track, type ConversionEvent } from "@/components/site/track";

/** Fires a conversion event once per browser session (dedupe key) after a server-verified state. */
export function TrackEvent({ event, dedupeKey, params }: { event: ConversionEvent; dedupeKey: string; params?: Record<string, string | number> }) {
  useEffect(() => {
    track(event, params ?? {}, dedupeKey);
  }, [event, dedupeKey, params]);
  return null;
}
