/** Shared ops display constants (safe to import from server and client components). */

export const APPOINTMENT_BLOCK: Record<string, string> = {
  hold: "border-warning/60 bg-warning-bg",
  pending_deposit: "border-warning/60 bg-warning-bg",
  confirmed: "border-success/50 bg-success-bg",
  checked_in: "border-info/50 bg-info-bg",
  in_progress: "border-brand bg-brand/20",
  completed: "border-border-strong bg-surface-3 opacity-80",
  no_show: "border-danger/50 bg-danger-bg",
  cancelled: "border-border bg-surface-2 opacity-60 line-through",
  expired: "border-border bg-surface-2 opacity-60",
};

export const APPOINTMENT_STATUS_LABELS: Record<string, string> = {
  hold: "Hold",
  pending_deposit: "Pending deposit",
  confirmed: "Confirmed",
  checked_in: "Checked in",
  in_progress: "In progress",
  completed: "Completed",
  no_show: "No-show",
  cancelled: "Cancelled",
  expired: "Expired",
};

export const HATCHED_STATUSES = ["hold", "pending_deposit"];

export const HATCH_STYLE = { backgroundImage: "repeating-linear-gradient(135deg, transparent 0 7px, rgba(161, 98, 7, 0.14) 7px 13px)" };

export const PHOTO_STAGES = [
  { value: "checkin", label: "Check-in" },
  { value: "before", label: "Before" },
  { value: "during", label: "During" },
  { value: "after", label: "After" },
];

export const PO_STATUS_TABS = [
  { key: "open", label: "Open", statuses: ["draft", "pending_approval", "approved", "sent", "partial"] },
  { key: "draft", label: "Draft", statuses: ["draft"] },
  { key: "pending_approval", label: "Needs approval", statuses: ["pending_approval"] },
  { key: "approved", label: "Approved", statuses: ["approved"] },
  { key: "sent", label: "Sent", statuses: ["sent"] },
  { key: "partial", label: "Partial", statuses: ["partial"] },
  { key: "received", label: "Received", statuses: ["received"] },
  { key: "cancelled", label: "Cancelled", statuses: ["cancelled"] },
  { key: "all", label: "All", statuses: [] as string[] },
];

export const INVENTORY_KINDS = [
  { value: "film", label: "Film" },
  { value: "tool", label: "Tool" },
  { value: "chemical", label: "Chemical" },
  { value: "consumable", label: "Consumable" },
  { value: "accessory", label: "Accessory" },
  { value: "part", label: "Part" },
];

export const INVENTORY_UNITS = [
  { value: "ft", label: "Linear ft" },
  { value: "sqft", label: "Sq ft" },
  { value: "each", label: "Each" },
  { value: "oz", label: "Ounce" },
  { value: "box", label: "Box" },
];

export const TXN_TYPE_LABELS: Record<string, string> = {
  receive: "Receive",
  consume: "Job usage",
  waste: "Waste",
  damage: "Damage",
  return: "Return",
  transfer_in: "Transfer in",
  transfer_out: "Transfer out",
  adjust: "Adjustment",
  count: "Physical count",
};

export function formatQty(n: number, unit?: string | null) {
  const v = Math.abs(n) >= 100 ? n.toFixed(0) : Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, "");
  return unit ? `${v} ${unit}` : v;
}
