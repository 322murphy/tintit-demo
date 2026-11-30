import bcrypt from "bcryptjs";
import { randomInt } from "node:crypto";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import { commissionRecords, employeeProfiles, locationMemberships, locations, roles, timeOffRequests, users, type WeeklyHours } from "@/lib/db/schema";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { audit } from "./core";
import * as D from "./dashboard";

/**
 * Staff accounts, profiles, access, time off and commissions. Every mutation
 * is audited; role grants are limited to roles whose permissions the actor
 * already holds, and the last active owner can never be demoted or disabled.
 */

export type Actor = { orgId: string; userId: string; roleKey: string; permissions: string[]; locationIds: string[] | null };

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
export function generateTempPassword(length = 14) {
  let out = "";
  for (let i = 0; i < length; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return `${out.slice(0, 4)}-${out.slice(4, 9)}-${out.slice(9)}`;
}

export function canGrantRole(actor: Pick<Actor, "permissions">, role: { permissions: string[] }) {
  if (actor.permissions.includes("*")) return true;
  if (role.permissions.includes("*")) return false;
  return role.permissions.every((p) => actor.permissions.includes(p));
}

export async function staffRoles(db: DbOrTx, orgId: string) {
  return (await db.select().from(roles).where(eq(roles.orgId, orgId)).orderBy(asc(roles.name))).filter((r) => r.key !== "customer" && r.key !== "partner");
}

async function roleOrThrow(db: DbOrTx, orgId: string, key: string) {
  const [r] = await db.select().from(roles).where(and(eq(roles.orgId, orgId), eq(roles.key, key))).limit(1);
  if (!r || r.key === "customer" || r.key === "partner") throw badRequest("Choose a staff role.", { roleKey: "Invalid role" });
  return r;
}

function assertLocations(actor: Actor, ids: string[]) {
  if (actor.locationIds === null) return;
  if (ids.some((id) => !actor.locationIds!.includes(id))) throw forbidden("You can only assign locations you manage.");
}

/** Loads a staff member the actor may manage: location-scoped actors only reach people who share one of their locations. */
async function getStaff(db: DbOrTx, actor: Pick<Actor, "orgId" | "locationIds">, userId: string) {
  const [u] = await db.select().from(users).where(and(eq(users.id, userId), eq(users.orgId, actor.orgId), eq(users.kind, "staff"))).limit(1);
  if (!u) throw notFound("Employee");
  if (actor.locationIds !== null) {
    const mine = await db.select({ id: locationMemberships.locationId }).from(locationMemberships).where(eq(locationMemberships.userId, u.id));
    if (!mine.some((m) => actor.locationIds!.includes(m.id))) throw forbidden("This person isn’t at one of your locations.");
  }
  return u;
}

async function assertNotLastOwner(db: DbOrTx, orgId: string, user: typeof users.$inferSelect) {
  if (user.roleKey !== "owner" || !user.isActive) return;
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(users).where(and(eq(users.orgId, orgId), eq(users.kind, "staff"), eq(users.roleKey, "owner"), eq(users.isActive, true), ne(users.id, user.id)));
  if (!r || r.n === 0) throw conflict("This is the only active owner. Make someone else an owner first.");
}

export async function listEmployees(db: DbOrTx, orgId: string, locationIds: string[] | null) {
  const list = await db
    .select({ u: users, p: employeeProfiles, roleName: roles.name, allLocations: roles.allLocations })
    .from(users)
    .leftJoin(employeeProfiles, eq(employeeProfiles.userId, users.id))
    .leftJoin(roles, and(eq(roles.orgId, users.orgId), eq(roles.key, users.roleKey)))
    .where(and(eq(users.orgId, orgId), eq(users.kind, "staff")))
    .orderBy(asc(users.name));
  const mem = list.length ? await db.select({ userId: locationMemberships.userId, locationId: locationMemberships.locationId, name: locations.name }).from(locationMemberships).innerJoin(locations, eq(locations.id, locationMemberships.locationId)).where(inArray(locationMemberships.userId, list.map((l) => l.u.id))) : [];
  return list
    .map((r) => ({ ...r, locations: mem.filter((m) => m.userId === r.u.id) }))
    .filter((r) => locationIds === null || r.allLocations || r.locations.some((m) => locationIds.includes(m.locationId)));
}

export type NewEmployeeInput = { name: string; email: string; phone: string | null; roleKey: string; locationIds: string[]; title: string | null; isInstaller: boolean; department: string | null };

export async function createEmployee(db: DbOrTx, actor: Actor, input: NewEmployeeInput) {
  const role = await roleOrThrow(db, actor.orgId, input.roleKey);
  if (!canGrantRole(actor, role)) throw forbidden("You can’t grant a role with more access than your own.");
  assertLocations(actor, input.locationIds);
  if (!role.allLocations && !input.locationIds.length) throw badRequest("Choose at least one location.", { locationIds: "Choose at least one location" });
  const email = input.email.trim().toLowerCase();
  const [dupe] = await db.select({ id: users.id }).from(users).where(and(eq(users.orgId, actor.orgId), eq(users.email, email), eq(users.kind, "staff"))).limit(1);
  if (dupe) throw conflict("A staff account with that email already exists.");
  const validLocs = input.locationIds.length ? await db.select({ id: locations.id }).from(locations).where(and(eq(locations.orgId, actor.orgId), inArray(locations.id, input.locationIds))) : [];
  const tempPassword = generateTempPassword();
  const [u] = await db.insert(users).values({ orgId: actor.orgId, kind: "staff", email, name: input.name, phone: input.phone, roleKey: role.key, passwordHash: await bcrypt.hash(tempPassword, 10) }).returning();
  await db.insert(employeeProfiles).values({ userId: u.id, orgId: actor.orgId, title: input.title, department: input.department, isInstaller: input.isInstaller, skills: input.isInstaller ? ["automotive"] : [] });
  if (validLocs.length) await db.insert(locationMemberships).values(validLocs.map((l) => ({ userId: u.id, locationId: l.id })));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "employee.create", entityType: "user", entityId: u.id, summary: `Staff account created for ${input.name} (${role.name})`, after: { email, roleKey: role.key, locationIds: validLocs.map((l) => l.id) } });
  return { user: u, tempPassword };
}

export async function resetEmployeePassword(db: DbOrTx, actor: Actor, userId: string) {
  const u = await getStaff(db, actor, userId);
  const role = await roleOrThrow(db, actor.orgId, u.roleKey);
  if (!canGrantRole(actor, role) && u.id !== actor.userId) throw forbidden("You can’t reset the password of someone with more access than you.");
  const tempPassword = generateTempPassword();
  await db.update(users).set({ passwordHash: await bcrypt.hash(tempPassword, 10), sessionVersion: u.sessionVersion + 1 }).where(eq(users.id, u.id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "employee.password_reset", entityType: "user", entityId: u.id, summary: `Temporary password issued for ${u.name}; all sessions signed out` });
  return { tempPassword };
}

export async function updateAccess(db: DbOrTx, actor: Actor, userId: string, input: { roleKey: string; locationIds: string[]; isActive: boolean }) {
  const u = await getStaff(db, actor, userId);
  const current = await roleOrThrow(db, actor.orgId, u.roleKey);
  const next = await roleOrThrow(db, actor.orgId, input.roleKey);
  if (!canGrantRole(actor, current)) throw forbidden("You can’t change the access of someone with more access than you.");
  if (!canGrantRole(actor, next)) throw forbidden("You can’t grant a role with more access than your own.");
  if (u.id === actor.userId && (input.roleKey !== u.roleKey || !input.isActive)) throw conflict("You can’t change your own role or deactivate yourself.");
  if (input.roleKey !== "owner" || !input.isActive) await assertNotLastOwner(db, actor.orgId, u);
  assertLocations(actor, input.locationIds);
  if (!next.allLocations && !input.locationIds.length) throw badRequest("Choose at least one location.", { locationIds: "Choose at least one location" });
  const before = { roleKey: u.roleKey, isActive: u.isActive, locationIds: (await db.select().from(locationMemberships).where(eq(locationMemberships.userId, u.id))).map((m) => m.locationId) };
  const validLocs = input.locationIds.length ? await db.select({ id: locations.id }).from(locations).where(and(eq(locations.orgId, actor.orgId), inArray(locations.id, input.locationIds))) : [];
  const keep = actor.locationIds === null ? [] : before.locationIds.filter((id) => !actor.locationIds!.includes(id));
  const finalLocs = Array.from(new Set([...validLocs.map((l) => l.id), ...keep]));
  const revoke = before.isActive && !input.isActive;
  await db.update(users).set({ roleKey: next.key, isActive: input.isActive, ...(revoke || input.roleKey !== u.roleKey ? { sessionVersion: u.sessionVersion + 1 } : {}) }).where(eq(users.id, u.id));
  await db.delete(locationMemberships).where(eq(locationMemberships.userId, u.id));
  if (finalLocs.length) await db.insert(locationMemberships).values(finalLocs.map((id) => ({ userId: u.id, locationId: id })));
  const after = { roleKey: next.key, isActive: input.isActive, locationIds: finalLocs };
  const changes = [before.roleKey !== after.roleKey ? `role ${before.roleKey} → ${after.roleKey}` : "", before.isActive !== after.isActive ? (after.isActive ? "reactivated" : "deactivated") : "", before.locationIds.sort().join() !== [...finalLocs].sort().join() ? "locations changed" : ""].filter(Boolean);
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "employee.access", entityType: "user", entityId: u.id, summary: `Access updated for ${u.name}: ${changes.join(", ") || "no changes"}`, before, after });
  return after;
}

export type ProfileInput = { name: string; phone: string | null; title: string | null; department: string | null; employmentType: string; hireDate: string | null; hourlyCostCents: number | null; skills: string[]; color: string; isInstaller: boolean; notes: string | null };

export async function updateProfile(db: DbOrTx, actor: Actor, userId: string, input: ProfileInput) {
  const u = await getStaff(db, actor, userId);
  const [before] = await db.select().from(employeeProfiles).where(eq(employeeProfiles.userId, u.id)).limit(1);
  const patch = { title: input.title, department: input.department, employmentType: input.employmentType, hireDate: input.hireDate, skills: input.skills, color: input.color, isInstaller: input.isInstaller, notes: input.notes, ...(input.hourlyCostCents !== null ? { hourlyCostCents: input.hourlyCostCents } : {}) };
  if (before) await db.update(employeeProfiles).set(patch).where(eq(employeeProfiles.userId, u.id));
  else await db.insert(employeeProfiles).values({ userId: u.id, orgId: actor.orgId, ...patch });
  await db.update(users).set({ name: input.name, phone: input.phone }).where(eq(users.id, u.id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "employee.profile", entityType: "user", entityId: u.id, summary: `Profile updated for ${input.name}${input.hourlyCostCents !== null && before && before.hourlyCostCents !== input.hourlyCostCents ? " (hourly cost changed)" : ""}`, before, after: patch });
}

export async function setCertifications(db: DbOrTx, actor: Actor, userId: string, certs: { name: string; issuer?: string; expiresOn?: string }[]) {
  const u = await getStaff(db, actor, userId);
  await db.update(employeeProfiles).set({ certifications: certs }).where(eq(employeeProfiles.userId, u.id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "employee.certifications", entityType: "user", entityId: u.id, summary: `Certifications updated for ${u.name} (${certs.length})` });
}

export async function setWorkingHours(db: DbOrTx, actor: Actor, userId: string, hours: WeeklyHours) {
  const u = await getStaff(db, actor, userId);
  for (const v of Object.values(hours)) if (v && v.open >= v.close) throw badRequest("Closing time must be after opening time.");
  await db.update(employeeProfiles).set({ workingHours: hours }).where(eq(employeeProfiles.userId, u.id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "employee.hours", entityType: "user", entityId: u.id, summary: `Working hours updated for ${u.name}`, after: hours });
}

export async function requestTimeOff(db: DbOrTx, actor: Actor, userId: string, input: { startsAt: Date; endsAt: Date; reason: string | null; approve: boolean }) {
  const u = await getStaff(db, actor, userId);
  if (input.endsAt <= input.startsAt) throw badRequest("The end must be after the start.", { endsOn: "End must be after start" });
  const [row] = await db.insert(timeOffRequests).values({ orgId: actor.orgId, userId: u.id, startsAt: input.startsAt, endsAt: input.endsAt, reason: input.reason, status: input.approve ? "approved" : "pending", decidedBy: input.approve ? actor.userId : null }).returning();
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "employee.time_off_request", entityType: "user", entityId: u.id, summary: `Time off ${input.approve ? "recorded (approved)" : "requested"} for ${u.name}: ${input.startsAt.toISOString().slice(0, 10)} → ${input.endsAt.toISOString().slice(0, 10)}` });
  return row;
}

export async function decideTimeOff(db: DbOrTx, actor: Actor, requestId: string, approve: boolean) {
  const [r] = await db.select().from(timeOffRequests).where(and(eq(timeOffRequests.id, requestId), eq(timeOffRequests.orgId, actor.orgId))).limit(1);
  if (!r) throw notFound("Time-off request");
  if (r.userId === actor.userId && !actor.permissions.includes("*")) throw forbidden("Someone else must approve your own time off.");
  await db.update(timeOffRequests).set({ status: approve ? "approved" : "denied", decidedBy: actor.userId }).where(eq(timeOffRequests.id, r.id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: approve ? "employee.time_off_approve" : "employee.time_off_deny", entityType: "user", entityId: r.userId, summary: `Time off ${approve ? "approved" : "denied"} (${r.startsAt.toISOString().slice(0, 10)} → ${r.endsAt.toISOString().slice(0, 10)})` });
}

export async function setCommissionRules(db: DbOrTx, actor: Actor, userId: string, rules: { salesBps: number; installBps: number; flatPerJobCents: number }) {
  const u = await getStaff(db, actor, userId);
  await db.update(employeeProfiles).set({ commission: rules }).where(eq(employeeProfiles.userId, u.id));
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "employee.commission_rules", entityType: "user", entityId: u.id, summary: `Commission rules updated for ${u.name}`, after: rules });
}

/**
 * Creates pending commission records for jobs completed in the period.
 * Idempotent: one record per (employee, job, kind); existing ones are skipped.
 * Sales = estimate creator × salesBps; install = assigned installer × installBps; flat = assigned installer × flat amount.
 */
export async function calculateCommissions(db: DbOrTx, actor: Actor, input: { period: D.Period; tz: string; userId?: string | null }) {
  const rows = await D.rows<{ job_id: string; completed_at: string | Date; basis: number; user_id: string; kind: "sales" | "install" | "flat"; rate: number; flat: number; invoice_id: string | null }>(
    db,
    sql`with done as (
          select j.id, j.completed_at, j.estimate_id, ${D.jobPreTax("j")}::float8 as basis,
            (select i.id from invoices i where i.job_id = j.id and i.kind = 'final' and i.status <> 'void' limit 1) as invoice_id
          from jobs j where j.org_id = ${actor.orgId}::uuid and j.kind <> 'warranty' and j.status in ('completed','ready_for_pickup','delivered','closed')
            and j.completed_at >= ${input.period.from.toISOString()}::timestamptz and j.completed_at < ${input.period.to.toISOString()}::timestamptz
        )
        select d.id as job_id, d.completed_at, d.basis, e.created_by as user_id, 'sales' as kind, (ep.commission->>'salesBps')::int as rate, 0 as flat, d.invoice_id
          from done d join estimates e on e.id = d.estimate_id join employee_profiles ep on ep.user_id = e.created_by where (ep.commission->>'salesBps')::int > 0
        union all
        select d.id, d.completed_at, d.basis, ja.user_id, 'install', (ep.commission->>'installBps')::int, 0, d.invoice_id
          from done d join job_assignments ja on ja.job_id = d.id join employee_profiles ep on ep.user_id = ja.user_id where (ep.commission->>'installBps')::int > 0
        union all
        select d.id, d.completed_at, d.basis, ja.user_id, 'flat', 0, (ep.commission->>'flatPerJobCents')::int, d.invoice_id
          from done d join job_assignments ja on ja.job_id = d.id join employee_profiles ep on ep.user_id = ja.user_id where (ep.commission->>'flatPerJobCents')::int > 0`,
  );
  const wanted = rows.filter((r) => !input.userId || r.user_id === input.userId);
  if (!wanted.length) return { created: 0, skipped: 0, totalCents: 0 };
  const existing = await db.select({ userId: commissionRecords.userId, jobId: commissionRecords.jobId, kind: commissionRecords.kind }).from(commissionRecords).where(and(eq(commissionRecords.orgId, actor.orgId), inArray(commissionRecords.jobId, Array.from(new Set(wanted.map((w) => w.job_id))))));
  const seen = new Set(existing.map((e) => `${e.userId}:${e.jobId}:${e.kind}`));
  let created = 0;
  let totalCents = 0;
  for (const r of wanted) {
    const key = `${r.user_id}:${r.job_id}:${r.kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const basis = Math.round(Number(r.basis));
    const amount = r.kind === "flat" ? Number(r.flat) : Math.round((basis * Number(r.rate)) / 10000);
    if (amount <= 0) continue;
    const month = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", timeZone: input.tz }).format(new Date(r.completed_at));
    await db.insert(commissionRecords).values({ orgId: actor.orgId, userId: r.user_id, jobId: r.job_id, invoiceId: r.invoice_id, kind: r.kind, basisCents: r.kind === "flat" ? 0 : basis, rateBps: Number(r.rate), amountCents: amount, period: month, status: "pending" });
    created++;
    totalCents += amount;
  }
  await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "commissions.calculate", entityType: "commission", entityId: input.userId ?? null, summary: `Commissions calculated: ${created} new record(s), ${wanted.length - created} already existed` });
  return { created, skipped: wanted.length - created, totalCents };
}

export async function approveCommissions(db: DbOrTx, actor: Actor, userId: string, ids: string[]) {
  if (!ids.length) return 0;
  const res = await db.update(commissionRecords).set({ status: "approved" }).where(and(eq(commissionRecords.orgId, actor.orgId), eq(commissionRecords.userId, userId), inArray(commissionRecords.id, ids), eq(commissionRecords.status, "pending"))).returning({ id: commissionRecords.id, amount: commissionRecords.amountCents });
  if (res.length) await audit(db, { orgId: actor.orgId, userId: actor.userId, action: "commissions.approve", entityType: "commission", summary: `Approved ${res.length} commission record(s) totalling ${res.reduce((s, r) => s + r.amount, 0)} cents` });
  return res.length;
}

export async function timeSummary(db: DbOrTx, orgId: string, userId: string, period: D.Period) {
  const entries = await D.rows<{ id: string; started_at: string | Date; ended_at: string | Date | null; minutes: number | null; note: string | null; job_id: string | null; job_number: string | null; job_title: string | null }>(
    db,
    sql`select te.id, te.started_at, te.ended_at, te.minutes, te.note, j.id as job_id, j.number as job_number, j.title as job_title
        from time_entries te left join jobs j on j.id = te.job_id
        where te.org_id = ${orgId}::uuid and te.user_id = ${userId}::uuid and te.started_at >= ${period.from.toISOString()}::timestamptz and te.started_at < ${period.to.toISOString()}::timestamptz
        order by te.started_at desc limit 200`,
  );
  return entries.map((e) => ({ id: e.id, startedAt: new Date(e.started_at), endedAt: e.ended_at ? new Date(e.ended_at) : null, minutes: e.minutes === null ? null : Number(e.minutes), note: e.note, jobId: e.job_id, jobNumber: e.job_number, jobTitle: e.job_title }));
}

/** Payroll-prep rows: hours logged + commissions for jobs completed in the period. No tax math. */
export async function payrollRows(db: DbOrTx, orgId: string, period: D.Period, opts: { includeCost: boolean }) {
  const list = await D.rows<{ id: string; name: string; email: string; role_key: string; employment_type: string | null; hourly: number | null; minutes: number; pending: number; approved: number; exported: number }>(
    db,
    sql`select u.id, u.name, u.email, u.role_key, ep.employment_type, ep.hourly_cost_cents as hourly,
          coalesce((select sum(te.minutes) from time_entries te where te.user_id = u.id and te.started_at >= ${period.from.toISOString()}::timestamptz and te.started_at < ${period.to.toISOString()}::timestamptz), 0)::float8 as minutes,
          coalesce((select sum(cr.amount_cents) from commission_records cr join jobs j on j.id = cr.job_id where cr.user_id = u.id and cr.status = 'pending' and j.completed_at >= ${period.from.toISOString()}::timestamptz and j.completed_at < ${period.to.toISOString()}::timestamptz), 0)::float8 as pending,
          coalesce((select sum(cr.amount_cents) from commission_records cr join jobs j on j.id = cr.job_id where cr.user_id = u.id and cr.status = 'approved' and j.completed_at >= ${period.from.toISOString()}::timestamptz and j.completed_at < ${period.to.toISOString()}::timestamptz), 0)::float8 as approved,
          coalesce((select sum(cr.amount_cents) from commission_records cr join jobs j on j.id = cr.job_id where cr.user_id = u.id and cr.status = 'exported' and j.completed_at >= ${period.from.toISOString()}::timestamptz and j.completed_at < ${period.to.toISOString()}::timestamptz), 0)::float8 as exported
        from users u left join employee_profiles ep on ep.user_id = u.id where u.org_id = ${orgId}::uuid and u.kind = 'staff' and u.is_active order by u.name`,
  );
  return list.map((r) => ({
    userId: r.id,
    name: r.name,
    email: r.email,
    role: r.role_key,
    employmentType: r.employment_type ?? "",
    hours: Math.round((Number(r.minutes) / 60) * 100) / 100,
    hourlyCostCents: opts.includeCost ? Number(r.hourly ?? 0) : null,
    commissionPendingCents: Math.round(Number(r.pending)),
    commissionApprovedCents: Math.round(Number(r.approved) + Number(r.exported)),
  }));
}
