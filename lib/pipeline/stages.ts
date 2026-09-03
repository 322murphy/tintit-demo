export const DEFAULT_STAGES = [
  { slug: "new_lead", name: "New Lead", event: "lead.created", status: "new" },
  { slug: "contacted", name: "Contacted", event: "lead.contacted", status: "contacted" },
  { slug: "quote_sent", name: "Quote Sent", event: "quote.sent", status: "quote_sent" },
  { slug: "follow_up", name: "Follow-Up", event: "quote.follow_up", status: "follow_up" },
  { slug: "booked", name: "Booked", event: "appointment.booked", status: "booked" },
  { slug: "checked_in", name: "Checked In", event: "customer.checked_in", status: "checked_in" },
  { slug: "in_progress", name: "In Progress", event: "job.started", status: "in_progress" },
  { slug: "ready_for_pickup", name: "Ready for Pickup", event: "job.ready", status: "ready_for_pickup" },
  { slug: "completed", name: "Completed", event: "job.completed", status: "completed" },
  { slug: "lost", name: "Lost", event: "lead.lost", status: "lost" },
] as const;

export type PipelineEvent =
  | "lead.created"
  | "lead.contacted"
  | "quote.sent"
  | "quote.accepted"
  | "appointment.booked"
  | "customer.checked_in"
  | "job.started"
  | "job.ready"
  | "job.completed"
  | "lead.lost";

const EVENT_TO_SLUG: Record<string, string> = {
  "lead.created": "new_lead",
  "lead.contacted": "contacted",
  "quote.sent": "quote_sent",
  "quote.generated": "quote_sent",
  "quote.accepted": "follow_up",
  "appointment.booked": "booked",
  "customer.checked_in": "checked_in",
  "job.started": "in_progress",
  "job.status_changed": "in_progress",
  "job.ready": "ready_for_pickup",
  "job.completed": "completed",
  "lead.lost": "lost",
};

export function stageSlugForEvent(event: string) {
  return EVENT_TO_SLUG[event] ?? null;
}
