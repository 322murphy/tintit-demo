"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { customers, estimates } from "@/lib/db/schema";
import { clientIp } from "@/lib/auth/session";
import { resolveToken } from "@/lib/auth/tokens";
import { rateLimit } from "@/lib/rate-limit";
import { runAction, zf, type ActionState } from "@/lib/action";
import { AppError, badRequest, notFound } from "@/lib/errors";
import { acceptEstimate } from "@/lib/services/estimates";
import { recordInbound } from "@/lib/services/messaging";
import { logActivity, notify } from "@/lib/services/core";
import { kickJobs } from "@/lib/jobs-runner";

async function estimateFromToken(token: string) {
  const db = await getDb();
  const tok = await resolveToken(db, token, "estimate");
  if (!tok?.entityId) throw new AppError("This estimate link has expired. Contact us for a fresh link.", "not_found");
  const [est] = await db.select().from(estimates).where(and(eq(estimates.id, tok.entityId), eq(estimates.orgId, tok.orgId))).limit(1);
  if (!est) throw notFound("Estimate");
  const [customer] = await db.select().from(customers).where(eq(customers.id, est.customerId)).limit(1);
  return { db, orgId: tok.orgId, est, customer };
}

const approveSchema = z.object({
  token: z.string().min(16).max(128),
  optionId: z.string().uuid("Choose an option"),
  signerName: zf.req("Your full name", 120).refine((v) => v.split(/\s+/).filter(Boolean).length >= 2, "Type your first and last name"),
  signature: z.string().max(200_000).optional(),
  agree: zf.bool(),
});

export async function approveEstimate(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(approveSchema, form, async (input) => {
    if (!input.agree) throw badRequest("Please agree to the estimate terms and cancellation policy.", { agree: "Required to approve" });
    const ip = await clientIp();
    if (!rateLimit(`approve:${ip}`, 10, 10 * 60).ok) throw new AppError("Too many attempts. Please wait a few minutes.", "rate_limited");
    const drawn = input.signature && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(input.signature) ? input.signature : null;
    const { db, orgId, est, customer } = await estimateFromToken(input.token);
    const userAgent = (await headers()).get("user-agent");
    await db.transaction(async (tx) =>
      acceptEstimate(tx, orgId, {
        estimateId: est.id,
        optionId: input.optionId,
        signerName: input.signerName,
        signerEmail: customer?.email ?? null,
        signatureKind: drawn ? "drawn" : "typed",
        signatureData: drawn ?? input.signerName,
        ip,
        userAgent,
      }),
    );
    kickJobs();
    redirect(`/book?estimate=${encodeURIComponent(input.token)}`);
  });
}

export async function requestEstimateChanges(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ token: z.string().min(16).max(128), message: zf.req("Your message", 2000) }), form, async (input) => {
    const ip = await clientIp();
    if (!rateLimit(`estimate-change:${ip}`, 5, 10 * 60).ok) throw new AppError("Too many messages. Please wait a few minutes.", "rate_limited");
    const { db, orgId, est, customer } = await estimateFromToken(input.token);
    await db.transaction(async (tx) => {
      await recordInbound(tx, { orgId, customerId: est.customerId, channel: "web", from: customer?.email ?? customer?.phone ?? "estimate page", subject: `Change request — estimate ${est.number}`, body: `Change request for estimate ${est.number}:\n\n${input.message}`, leadId: est.leadId });
      await logActivity(tx, { orgId, type: "estimate.change_requested", summary: `Customer requested changes to ${est.number}`, body: input.message, customerId: est.customerId, estimateId: est.id, leadId: est.leadId });
      await notify(tx, { orgId, title: `Change request on estimate ${est.number}`, body: input.message.slice(0, 200), link: `/admin/estimates/${est.id}`, roleKeys: ["manager", "sales"], level: "info", locationId: est.locationId });
    });
    return { message: "Thanks — we got your note and will send an updated estimate shortly." };
  });
}
