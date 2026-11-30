"use server";

import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { roles, users } from "@/lib/db/schema";
import { staffAction } from "@/lib/auth/session";
import { runAction, zf, type ActionState } from "@/lib/action";
import { ACTIONS, MODULES } from "@/lib/auth/permissions";
import { audit } from "@/lib/services/core";
import { badRequest, notFound } from "@/lib/errors";
import { slugify } from "@/lib/utils";
import { assertSensitive } from "@/lib/services/settings-admin";

const VALID = new Set(Object.keys(MODULES).flatMap((m) => ACTIONS.map((a) => `${m}.${a}`)));

function refresh() {
  revalidatePath("/admin/settings/roles");
  revalidatePath("/admin", "layout");
}

export async function saveRolePermissions(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(
    z.object({ id: zf.uuid(), name: zf.req("Name", 80), description: zf.optStr(300), perm: z.array(z.string()).default([]), allLocations: zf.bool() }),
    form,
    async (i) => {
      const ctx = await staffAction("settings.view");
      assertSensitive(ctx);
      const db = await getDb();
      const [role] = await db.select().from(roles).where(and(eq(roles.id, i.id), eq(roles.orgId, ctx.orgId))).limit(1);
      if (!role) throw notFound("Role");
      if (role.key === "owner") throw badRequest("The owner role always has full access and cannot be changed.");
      if (role.key === "customer" || role.key === "partner") throw badRequest("Portal roles are scoped to their own records and have no staff permissions.");
      const perms = Array.from(new Set(i.perm.filter((p) => VALID.has(p)))).sort();
      // Any action on a module implies being able to view it.
      for (const p of [...perms]) {
        const view = `${p.split(".")[0]}.view`;
        if (!perms.includes(view)) perms.push(view);
      }
      perms.sort();
      if (role.key === ctx.roleKey && (!perms.includes("settings.view") || !perms.includes("settings.approve"))) {
        throw badRequest("This is your own role — removing Settings view/approve would lock you out of this page. Ask the owner to make that change.");
      }
      const after = { name: i.name, description: i.description, permissions: perms, allLocations: i.allLocations };
      await db.update(roles).set(after).where(eq(roles.id, role.id));
      await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "role.update", entityType: "role", entityId: role.id, summary: `Permissions updated for “${i.name}” (${perms.length} granted)`, before: { name: role.name, description: role.description, permissions: role.permissions, allLocations: role.allLocations }, after });
      refresh();
      return { message: "Role saved. Signed-in users get the new permissions on their next page load." };
    },
  );
}

export async function createRole(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ name: zf.req("Name", 80), key: z.string().trim().max(40).default(""), description: zf.optStr(300), copyFrom: zf.optUuid(), allLocations: zf.bool() }), form, async (i) => {
    const ctx = await staffAction("settings.view");
    assertSensitive(ctx);
    const db = await getDb();
    const key = slugify(i.key || i.name).replace(/-/g, "_");
    if (!key || ["owner", "customer", "partner"].includes(key)) throw badRequest("Choose a different key.", { key: "Reserved" });
    const [dupe] = await db.select({ id: roles.id }).from(roles).where(and(eq(roles.orgId, ctx.orgId), eq(roles.key, key))).limit(1);
    if (dupe) throw badRequest("A role with that key exists.", { key: "Already in use" });
    let permissions: string[] = [];
    if (i.copyFrom) {
      const [src] = await db.select().from(roles).where(and(eq(roles.id, i.copyFrom), eq(roles.orgId, ctx.orgId))).limit(1);
      permissions = (src?.permissions ?? []).filter((p) => p !== "*");
    }
    const [created] = await db.insert(roles).values({ orgId: ctx.orgId, key, name: i.name, description: i.description, permissions, allLocations: i.allLocations, isSystem: false }).returning();
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "role.create", entityType: "role", entityId: created.id, summary: `Custom role “${i.name}” created`, after: { key, permissions, allLocations: i.allLocations } });
    refresh();
    return { message: "Role created.", data: { id: created.id } };
  });
}

export async function deleteRole(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(z.object({ id: zf.uuid() }), form, async ({ id }) => {
    const ctx = await staffAction("settings.view");
    assertSensitive(ctx);
    const db = await getDb();
    const [role] = await db.select().from(roles).where(and(eq(roles.id, id), eq(roles.orgId, ctx.orgId))).limit(1);
    if (!role) throw notFound("Role");
    if (role.isSystem) throw badRequest("Built-in roles cannot be deleted.");
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(users).where(and(eq(users.orgId, ctx.orgId), eq(users.roleKey, role.key)));
    if (n > 0) throw badRequest(`${n} user(s) still have this role. Reassign them in Employees first.`);
    await db.delete(roles).where(eq(roles.id, id));
    await audit(db, { orgId: ctx.orgId, userId: ctx.userId, action: "role.delete", entityType: "role", entityId: id, summary: `Custom role “${role.name}” deleted`, before: role });
    refresh();
    return { message: "Role deleted." };
  });
}
