"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, type DbOrTx } from "@/lib/db";
import { filmProducts, filmRolls, inventoryItems, locationMemberships, roles, tasks, users } from "@/lib/db/schema";
import { staffAction, canAccessLocation, type Ctx } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { getJob } from "@/lib/services/jobs";
import { logActivity, notify } from "@/lib/services/core";
import { errorMessage, forbidden } from "@/lib/errors";

async function scopedJob(db: DbOrTx, ctx: Ctx, jobId: string) {
  const job = await getJob(db, ctx.orgId, jobId);
  if (!canAccessLocation(ctx, job.locationId)) throw forbidden();
  return job;
}

/** First active staff member with one of the roles who works at the location (or all locations). */
async function assigneeFor(db: DbOrTx, orgId: string, locationId: string, roleKeys: string[]) {
  const rows = await db
    .select({ id: users.id, roleKey: users.roleKey, all: roles.allLocations, member: sql<boolean>`exists(select 1 from ${locationMemberships} where ${locationMemberships.userId} = ${users.id} and ${locationMemberships.locationId} = ${locationId})` })
    .from(users)
    .leftJoin(roles, and(eq(roles.orgId, users.orgId), eq(roles.key, users.roleKey)))
    .where(and(eq(users.orgId, orgId), eq(users.kind, "staff"), eq(users.isActive, true), inArray(users.roleKey, roleKeys)));
  for (const key of roleKeys) {
    const hit = rows.find((r) => r.roleKey === key && (r.member || r.all));
    if (hit) return hit.id;
  }
  return null;
}

export type RollLookup = { ok: true; roll: { id: string; code: string; item: string; film: string | null; widthIn: number; remainingFt: number; lotNumber: string | null; matchesJob: boolean } } | { ok: false; error: string };

/** Resolves a scanned/typed roll code at the job's location. */
export async function lookupRollAction(code: string, jobId: string): Promise<RollLookup> {
  try {
    const ctx = await staffAction("jobs.update");
    const clean = z.string().trim().min(1).max(64).parse(code).toUpperCase();
    const db = await getDb();
    const job = await scopedJob(db, ctx, jobId);
    const [row] = await db
      .select({ r: filmRolls, item: inventoryItems.name, filmProductId: inventoryItems.filmProductId, film: filmProducts.name })
      .from(filmRolls)
      .innerJoin(inventoryItems, eq(inventoryItems.id, filmRolls.itemId))
      .leftJoin(filmProducts, eq(filmProducts.id, inventoryItems.filmProductId))
      .where(and(eq(filmRolls.orgId, ctx.orgId), sql`upper(${filmRolls.code}) = ${clean}`))
      .limit(1);
    if (!row) return { ok: false, error: `No roll with code ${clean}.` };
    if (row.r.locationId !== job.locationId) return { ok: false, error: `Roll ${row.r.code} belongs to another location.` };
    if (["depleted", "damaged", "returned"].includes(row.r.status)) return { ok: false, error: `Roll ${row.r.code} is ${row.r.status}.` };
    return { ok: true, roll: { id: row.r.id, code: row.r.code, item: row.item, film: row.film, widthIn: row.r.widthIn, remainingFt: row.r.remainingFt, lotNumber: row.r.lotNumber, matchesJob: !job.filmProductId || row.filmProductId === job.filmProductId } };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}

export async function reportIssueAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ jobId: zf.uuid(), severity: z.enum(["normal", "high", "urgent"]), description: zf.req("Description", 2000) }), form, async (i) => {
    const ctx = await staffAction("jobs.view");
    const db = await getDb();
    const job = await scopedJob(db, ctx, i.jobId);
    const assignee = await assigneeFor(db, ctx.orgId, job.locationId, ["manager", "admin", "owner"]);
    await db.transaction(async (tx) => {
      await tx.insert(tasks).values({
        orgId: ctx.orgId,
        locationId: job.locationId,
        title: `Issue on ${job.number}: ${i.description.slice(0, 80)}`,
        description: `${i.description}\n\nReported by ${ctx.name} from the installer app.`,
        priority: i.severity,
        department: "production",
        assignedTo: assignee,
        relatedType: "job",
        relatedId: job.id,
        createdBy: ctx.userId,
        dueAt: new Date(Date.now() + (i.severity === "urgent" ? 1 : 4) * 3600_000),
      });
      await logActivity(tx, { orgId: ctx.orgId, type: "job.issue", summary: `Issue reported on ${job.number} (${i.severity})`, body: i.description, customerId: job.customerId, jobId: job.id, userId: ctx.userId });
      await notify(tx, { orgId: ctx.orgId, title: `Installer issue on ${job.number}`, body: i.description.slice(0, 200), link: `/admin/jobs/${job.id}`, level: i.severity === "normal" ? "info" : "warning", ...(assignee ? { userId: assignee } : { roleKeys: ["manager", "owner"] }), locationId: job.locationId });
    });
    revalidatePath(`/installer/jobs/${job.id}`);
    revalidatePath(`/admin/jobs/${job.id}`);
    return { message: "Issue reported — a manager has been notified." };
  });
}

export async function requestMaterialsAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ jobId: zf.uuid(), items: zf.req("What do you need?", 1000), urgency: z.enum(["normal", "high", "urgent"]) }), form, async (i) => {
    const ctx = await staffAction("jobs.view");
    const db = await getDb();
    const job = await scopedJob(db, ctx, i.jobId);
    const assignee = await assigneeFor(db, ctx.orgId, job.locationId, ["inventory_manager", "manager", "owner"]);
    await db.transaction(async (tx) => {
      await tx.insert(tasks).values({
        orgId: ctx.orgId,
        locationId: job.locationId,
        title: `Material request for ${job.number}`,
        description: `${i.items}\n\nRequested by ${ctx.name} from the installer app.`,
        priority: i.urgency,
        department: "inventory",
        assignedTo: assignee,
        relatedType: "job",
        relatedId: job.id,
        createdBy: ctx.userId,
        dueAt: new Date(Date.now() + (i.urgency === "urgent" ? 1 : 8) * 3600_000),
      });
      await logActivity(tx, { orgId: ctx.orgId, type: "job.material_request", summary: `Materials requested for ${job.number}`, body: i.items, customerId: job.customerId, jobId: job.id, userId: ctx.userId });
      await notify(tx, { orgId: ctx.orgId, title: `Material request — ${job.number}`, body: i.items.slice(0, 200), link: "/admin/inventory", level: i.urgency === "normal" ? "info" : "warning", ...(assignee ? { userId: assignee } : { roleKeys: ["inventory_manager"] }), locationId: job.locationId });
    });
    revalidatePath(`/installer/jobs/${job.id}`);
    return { message: "Request sent to inventory." };
  });
}
