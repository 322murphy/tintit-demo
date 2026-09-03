import type { UserRole } from "@/lib/auth/session";

export const PERMISSIONS = {
  "dashboard.view": ["owner", "manager", "sales", "front_desk"],
  "dashboard.owner": ["owner"],
  "customers.read": ["owner", "manager", "sales", "front_desk", "installer"],
  "customers.write": ["owner", "manager", "sales", "front_desk"],
  "pipeline.view": ["owner", "manager", "sales", "front_desk"],
  "pipeline.write": ["owner", "manager", "sales"],
  "quotes.read": ["owner", "manager", "sales", "front_desk"],
  "quotes.write": ["owner", "manager", "sales", "front_desk"],
  "schedule.read": ["owner", "manager", "sales", "front_desk", "installer"],
  "schedule.write": ["owner", "manager", "sales", "front_desk"],
  "jobs.read": ["owner", "manager", "sales", "front_desk", "installer"],
  "jobs.write": ["owner", "manager", "front_desk", "installer"],
  "jobs.finance": ["owner", "manager", "front_desk"],
  "payments.write": ["owner", "manager", "front_desk"],
  "inbox.write": ["owner", "manager", "sales", "front_desk"],
  "inventory.read": ["owner", "manager", "installer"],
  "inventory.write": ["owner", "manager"],
  "reports.view": ["owner", "manager"],
  "settings.write": ["owner"],
  "employees.write": ["owner", "manager"],
  "ai.use": ["owner", "manager", "sales"],
  "installer.mobile": ["owner", "manager", "installer"],
} as const;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: UserRole, permission: Permission) {
  if (role === "owner") return true;
  const allowed = PERMISSIONS[permission] as readonly string[];
  return allowed.includes(role);
}

export function assertCan(role: UserRole, permission: Permission) {
  if (!can(role, permission)) {
    throw new Error("You do not have permission to perform this action.");
  }
}
