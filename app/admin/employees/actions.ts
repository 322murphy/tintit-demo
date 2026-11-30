"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { employeeProfiles, users, type WeeklyHours } from "@/lib/db/schema";
import { staffAction, can } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { orgTimezone } from "@/lib/services/core";
import { resolvePeriod } from "@/lib/services/dashboard";
import { zonedToUtc, addDaysToKey } from "@/lib/dates";
import * as E from "@/lib/services/employees";
import { formatCents } from "@/lib/money";
import { badRequest, notFound } from "@/lib/errors";

const actorOf = (ctx: Awaited<ReturnType<typeof staffAction>>): E.Actor => ({ orgId: ctx.orgId, userId: ctx.userId, roleKey: ctx.roleKey, permissions: ctx.permissions, locationIds: ctx.locationIds });

export async function createEmployeeAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({ name: zf.req("Name", 120), email: z.string().trim().toLowerCase().email("Enter a valid email"), phone: zf.optStr(30), roleKey: zf.req("Role", 40), locationIds: z.array(z.string().uuid()).optional().default([]), title: zf.optStr(80), department: zf.optStr(60), isInstaller: zf.bool() }),
    form,
    async (input) => {
      const ctx = await staffAction("employees.create");
      const db = await getDb();
      const res = await db.transaction(async (tx) => E.createEmployee(tx, actorOf(ctx), input));
      revalidatePath("/admin/employees");
      return { message: `Account created for ${input.name}.`, data: { id: res.user.id, tempPassword: res.tempPassword, email: res.user.email } };
    },
  );
}

export async function resetPasswordAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ userId: zf.uuid() }), form, async ({ userId }) => {
    const ctx = await staffAction("employees.update");
    const db = await getDb();
    const res = await db.transaction(async (tx) => E.resetEmployeePassword(tx, actorOf(ctx), userId));
    revalidatePath(`/admin/employees/${userId}`);
    return { message: "Temporary password issued. All of this person’s sessions were signed out.", data: { tempPassword: res.tempPassword } };
  });
}

export async function updateAccessAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ userId: zf.uuid(), roleKey: zf.req("Role", 40), locationIds: z.array(z.string().uuid()).optional().default([]), isActive: zf.bool() }), form, async (input) => {
    const ctx = await staffAction("employees.update");
    const db = await getDb();
    await db.transaction(async (tx) => E.updateAccess(tx, actorOf(ctx), input.userId, input));
    revalidatePath(`/admin/employees/${input.userId}`);
    revalidatePath("/admin/employees");
    return { message: "Access updated." };
  });
}

export async function updateProfileAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({
      userId: zf.uuid(),
      name: zf.req("Name", 120),
      phone: zf.optStr(30),
      title: zf.optStr(80),
      department: zf.optStr(60),
      employmentType: z.enum(["full_time", "part_time", "contractor", "seasonal"]),
      hireDate: zf.optDate(),
      hourlyCost: z.string().optional(),
      skills: zf.optStr(400),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a color"),
      isInstaller: zf.bool(),
      notes: zf.optStr(2000),
    }),
    form,
    async (input) => {
      const ctx = await staffAction("employees.update");
      let hourlyCostCents: number | null = null;
      if (input.hourlyCost !== undefined && can(ctx, "financials.view")) {
        const parsed = zf.money().safeParse(input.hourlyCost);
        if (!parsed.success || parsed.data < 0) throw badRequest("Enter an hourly cost like 28.00", { hourlyCost: "Invalid amount" });
        hourlyCostCents = parsed.data;
      }
      const db = await getDb();
      await db.transaction(async (tx) =>
        E.updateProfile(tx, actorOf(ctx), input.userId, {
          name: input.name,
          phone: input.phone,
          title: input.title,
          department: input.department,
          employmentType: input.employmentType,
          hireDate: input.hireDate,
          hourlyCostCents,
          skills: (input.skills ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean).slice(0, 20),
          color: input.color,
          isInstaller: input.isInstaller,
          notes: input.notes,
        }),
      );
      revalidatePath(`/admin/employees/${input.userId}`);
      return { message: "Profile saved." };
    },
  );
}

export async function addCertificationAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ userId: zf.uuid(), name: zf.req("Certification", 120), issuer: zf.optStr(120), expiresOn: zf.optDate() }), form, async (input) => {
    const ctx = await staffAction("employees.update");
    const db = await getDb();
    const [p] = await db.select().from(employeeProfiles).where(and(eq(employeeProfiles.userId, input.userId), eq(employeeProfiles.orgId, ctx.orgId))).limit(1);
    if (!p) throw notFound("Employee profile");
    const certs = [...p.certifications.filter((c) => c.name !== "Add verified certifications here"), { name: input.name, issuer: input.issuer ?? undefined, expiresOn: input.expiresOn ?? undefined }];
    await E.setCertifications(db, actorOf(ctx), input.userId, certs);
    revalidatePath(`/admin/employees/${input.userId}`);
    return { message: "Certification added." };
  });
}

export async function removeCertificationAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ userId: zf.uuid(), index: zf.int(0, 100) }), form, async ({ userId, index }) => {
    const ctx = await staffAction("employees.update");
    const db = await getDb();
    const [p] = await db.select().from(employeeProfiles).where(and(eq(employeeProfiles.userId, userId), eq(employeeProfiles.orgId, ctx.orgId))).limit(1);
    if (!p) throw notFound("Employee profile");
    await E.setCertifications(db, actorOf(ctx), userId, p.certifications.filter((_, i) => i !== index));
    revalidatePath(`/admin/employees/${userId}`);
    return { message: "Certification removed." };
  });
}

export async function setHoursAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ userId: zf.uuid() }).passthrough(), form, async (input) => {
    const ctx = await staffAction("employees.update");
    const raw = input as Record<string, unknown>;
    const hours: WeeklyHours = {};
    const t = /^([01]\d|2[0-3]):[0-5]\d$/;
    for (let d = 0; d < 7; d++) {
      if (raw[`on_${d}`] !== "on") {
        hours[String(d)] = null;
        continue;
      }
      const open = String(raw[`open_${d}`] ?? "");
      const close = String(raw[`close_${d}`] ?? "");
      if (!t.test(open) || !t.test(close)) throw badRequest("Enter start and end times for each working day.", { [`open_${d}`]: "Required" });
      hours[String(d)] = { open, close };
    }
    const db = await getDb();
    await E.setWorkingHours(db, actorOf(ctx), input.userId, hours);
    revalidatePath(`/admin/employees/${input.userId}`);
    return { message: "Working hours saved — online availability updates immediately." };
  });
}

export async function requestTimeOffAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ userId: zf.uuid(), startsOn: zf.date(), endsOn: zf.date(), allDay: zf.bool(), startTime: zf.optStr(5), endTime: zf.optStr(5), reason: zf.optStr(300), approve: zf.bool() }), form, async (input) => {
    const ctx = await staffAction("employees.update");
    const db = await getDb();
    const tz = await orgTimezone(db, ctx.orgId);
    const startsAt = zonedToUtc(input.startsOn, input.allDay || !input.startTime ? "00:00" : input.startTime, tz);
    const endsAt = input.allDay || !input.endTime ? zonedToUtc(addDaysToKey(input.endsOn, 1), "00:00", tz) : zonedToUtc(input.endsOn, input.endTime, tz);
    await E.requestTimeOff(db, actorOf(ctx), input.userId, { startsAt, endsAt, reason: input.reason, approve: input.approve && can(ctx, "employees.approve") });
    revalidatePath(`/admin/employees/${input.userId}`);
    return { message: input.approve && can(ctx, "employees.approve") ? "Time off recorded and approved — those hours are now blocked in scheduling." : "Time-off request created (pending approval)." };
  });
}

export async function decideTimeOffAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid(), userId: zf.uuid(), decision: z.enum(["approve", "deny"]) }), form, async (input) => {
    const ctx = await staffAction(["employees.update", "employees.approve"]);
    const db = await getDb();
    await E.decideTimeOff(db, actorOf(ctx), input.id, input.decision === "approve");
    revalidatePath(`/admin/employees/${input.userId}`);
    return { message: input.decision === "approve" ? "Approved — availability updated." : "Request denied." };
  });
}

export async function commissionRulesAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ userId: zf.uuid(), salesPct: z.coerce.number().min(0).max(50), installPct: z.coerce.number().min(0).max(50), flat: zf.money() }), form, async (input) => {
    const ctx = await staffAction(["employees.update", "financials.view"]);
    if (input.flat < 0) throw badRequest("Flat amount can’t be negative.", { flat: "Invalid amount" });
    const db = await getDb();
    await E.setCommissionRules(db, actorOf(ctx), input.userId, { salesBps: Math.round(input.salesPct * 100), installBps: Math.round(input.installPct * 100), flatPerJobCents: input.flat });
    revalidatePath(`/admin/employees/${input.userId}`);
    return { message: "Commission rules saved. They apply to future calculations." };
  });
}

export async function calculateCommissionsAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ userId: zf.optUuid(), range: zf.optStr(10), from: zf.optStr(10), to: zf.optStr(10) }), form, async (input) => {
    const ctx = await staffAction(["employees.update", "financials.view"]);
    const db = await getDb();
    const tz = await orgTimezone(db, ctx.orgId);
    const period = resolvePeriod(input.range ?? "mtd", input.from ?? undefined, input.to ?? undefined, tz);
    const res = await db.transaction(async (tx) => E.calculateCommissions(tx, actorOf(ctx), { period, tz, userId: input.userId }));
    revalidatePath(input.userId ? `/admin/employees/${input.userId}` : "/admin/employees");
    return { message: res.created ? `${res.created} new commission record(s) totalling ${formatCents(res.totalCents)} (pending). ${res.skipped} already existed.` : `No new commissions — ${res.skipped} record(s) already existed for ${period.label.toLowerCase()}.` };
  });
}

export async function approveCommissionsAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ userId: zf.uuid(), ids: z.array(z.string().uuid()).min(1, "Select at least one record") }), form, async (input) => {
    const ctx = await staffAction(["employees.approve", "financials.view"]);
    const db = await getDb();
    const [u] = await db.select({ id: users.id }).from(users).where(and(eq(users.id, input.userId), eq(users.orgId, ctx.orgId))).limit(1);
    if (!u) throw notFound("Employee");
    const n = await E.approveCommissions(db, actorOf(ctx), input.userId, input.ids);
    revalidatePath(`/admin/employees/${input.userId}`);
    return { message: `${n} commission record(s) approved.` };
  });
}
