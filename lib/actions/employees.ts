"use server";

import { getDb } from "@/lib/db";
import { employees, profiles } from "@/lib/db/schema";
import { requireStaff } from "@/lib/actions/auth";
import { assertCan } from "@/lib/auth/permissions";
import { hashPassword } from "@/lib/auth/session";
import type { UserRole } from "@/lib/auth/session";

export async function createEmployeeAction(formData: FormData) {
  const user = await requireStaff();
  assertCan(user.role, "employees.write");
  const db = await getDb();
  const password = String(formData.get("password") || "TintIt!demo");
  const [profile] = await db
    .insert(profiles)
    .values({
      email: String(formData.get("email")).toLowerCase(),
      passwordHash: await hashPassword(password),
      firstName: String(formData.get("firstName")),
      lastName: String(formData.get("lastName") || ""),
      role: String(formData.get("role")) as UserRole,
      phone: String(formData.get("phone") || "") || null,
    })
    .returning();
  await db.insert(employees).values({
    profileId: profile.id,
    title: String(formData.get("title") || ""),
    canInstall: formData.get("canInstall") === "on",
    canSell: formData.get("canSell") === "on",
  });
}
