/** Shared, framework-free display helpers for quote, booking and document screens. */

export function formatDuration(min: number | null | undefined) {
  if (!min || min <= 0) return "—";
  if (min < 60) return `About ${min} min`;
  const h = Math.round((min / 60) * 2) / 2;
  return `About ${h % 1 === 0 ? h.toFixed(0) : h.toFixed(1)} hour${h === 1 ? "" : "s"}`;
}

export const TIER_LABELS: Record<string, string> = { good: "Good", better: "Better", best: "Best" };

export const VLT_EXPLAINER =
  "VLT (visible light transmission) is the share of light that passes through the glass — lower numbers look darker. Shade and heat rejection are different things: heat performance comes from the film technology, not how dark it is.";

export const SHADE_RULES_NOTE = "Shade rules vary by state and by window. We review what's allowed for your vehicle before we install.";
