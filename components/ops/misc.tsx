"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Printer, Wifi, WifiOff } from "lucide-react";
import { buttonClass, type ButtonSize, type ButtonVariant } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function PrintButton({ label = "Print", variant = "outline", size = "sm" }: { label?: string; variant?: ButtonVariant; size?: ButtonSize }) {
  return (
    <button type="button" onClick={() => window.print()} className={cn(buttonClass(variant, size), "no-print")}>
      <Printer className="size-4" aria-hidden /> {label}
    </button>
  );
}

/** Refreshes server components on an interval while the tab is visible. */
export function AutoRefresh({ seconds = 30, paused = false }: { seconds?: number; paused?: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (paused) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => window.clearInterval(id);
  }, [router, seconds, paused]);
  return null;
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

/** Live HH:MM:SS clock = closed minutes + the running entry (if any). */
export function ElapsedClock({ runningSince, baseMinutes = 0, className }: { runningSince: string | null; baseMinutes?: number; className?: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    if (!runningSince) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [runningSince]);
  const running = runningSince && now ? Math.max(0, now - new Date(runningSince).getTime()) : 0;
  const total = Math.floor(baseMinutes * 60 + running / 1000);
  return (
    <span className={cn("tabular", className)} aria-live="off">
      {pad(Math.floor(total / 3600))}:{pad(Math.floor((total % 3600) / 60))}:{pad(total % 60)}
    </span>
  );
}

export function OnlineIndicator() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return (
    <span role="status" className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", online ? "bg-success-bg text-success" : "bg-danger-bg text-danger")}>
      {online ? <Wifi className="size-3.5" aria-hidden /> : <WifiOff className="size-3.5" aria-hidden />}
      {online ? "Online" : "Offline — changes will not save"}
    </span>
  );
}

/** Relative "time in stage" label that ticks each minute. */
export function SinceLabel({ since, className }: { since: string; className?: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  if (now === null) return <span className={className}>—</span>;
  const mins = Math.max(0, Math.floor((now - new Date(since).getTime()) / 60000));
  const label = mins < 60 ? `${mins}m` : mins < 1440 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${Math.floor(mins / 1440)}d ${Math.floor((mins % 1440) / 60)}h`;
  return <span className={className}>{label}</span>;
}
