import { getDb } from "@/lib/db";
import { activityLogs } from "@/lib/db/schema";

export async function logActivity(input: {
  type: string;
  summary: string;
  actorId?: string | null;
  customerId?: string | null;
  leadId?: string | null;
  quoteId?: string | null;
  appointmentId?: string | null;
  jobId?: string | null;
  invoiceId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  const db = await getDb();
  await db.insert(activityLogs).values({
    type: input.type,
    summary: input.summary,
    actorId: input.actorId ?? null,
    customerId: input.customerId ?? null,
    leadId: input.leadId ?? null,
    quoteId: input.quoteId ?? null,
    appointmentId: input.appointmentId ?? null,
    jobId: input.jobId ?? null,
    invoiceId: input.invoiceId ?? null,
    metadata: input.metadata ?? {},
  });
}
