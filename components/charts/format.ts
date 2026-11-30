export type ValueFormat = "money" | "number" | "percent" | "minutes";

export function formatValue(v: number, format: ValueFormat, compact = false) {
  if (format === "money") {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: compact ? "compact" : "standard", maximumFractionDigits: compact ? 1 : 0 }).format(v / 100);
  }
  if (format === "percent") return `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`;
  if (format === "minutes") return `${(v / 60).toFixed(1)} h`;
  return new Intl.NumberFormat("en-US", { notation: compact ? "compact" : "standard", maximumFractionDigits: 1 }).format(v);
}

export const CHART_COLORS = ["var(--brand)", "var(--info)", "var(--success)", "var(--warning)", "var(--danger)", "var(--text-muted)"];
