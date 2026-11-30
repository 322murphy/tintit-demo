import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { files, jobs, warrantyClaims } from "@/lib/db/schema";
import { getCtx, can } from "@/lib/auth/session";
import { readObject } from "@/lib/integrations/storage";

/**
 * Authorized file streaming. Staff need the permission for the owning module;
 * customers may only read customer-visible files attached to their own records.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getCtx();
  if (!ctx) return new Response("Unauthorized", { status: 401 });
  const db = await getDb();
  const [f] = await db.select().from(files).where(and(eq(files.id, id), eq(files.orgId, ctx.orgId))).limit(1);
  if (!f) return new Response("Not found", { status: 404 });

  let allowed = false;
  if (ctx.kind === "staff") {
    const perm = ({ job: "jobs.view", inspection: "jobs.view", expense: "financials.view", warranty_claim: "warranties.view", estimate: "estimates.view" } as const)[f.entityType as "job"] ?? "customers.view";
    allowed = can(ctx, perm);
  } else if (f.visibility === "customer") {
    if (f.entityType === "job") {
      const [j] = await db.select({ c: jobs.customerId, fleet: jobs.fleetAccountId }).from(jobs).where(eq(jobs.id, f.entityId)).limit(1);
      allowed = Boolean(j && (j.c === ctx.customerId || (ctx.fleetAccountId && j.fleet === ctx.fleetAccountId)));
    } else if (f.entityType === "warranty_claim") {
      const [c] = await db.select({ c: warrantyClaims.customerId }).from(warrantyClaims).where(eq(warrantyClaims.id, f.entityId)).limit(1);
      allowed = c?.c === ctx.customerId;
    } else if (f.entityType === "customer") {
      allowed = f.entityId === ctx.customerId;
    }
  }
  if (!allowed) return new Response("Forbidden", { status: 403 });

  const buf = await readObject(f.storagePath);
  if (!buf) return new Response("File missing", { status: 404 });
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": f.mime,
      "Content-Length": String(buf.length),
      "Content-Disposition": `${f.mime === "application/pdf" ? "attachment" : "inline"}; filename="${f.filename.replace(/"/g, "")}"`,
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
