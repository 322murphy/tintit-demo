import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, eq, notInArray, sql } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { roles, users } from "@/lib/db/schema";
import { Card, CardBody, CardHeader, Alert, Badge } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { ActionButton } from "@/components/settings/action-button";
import { NewRoleForm, RoleMatrix } from "@/components/settings/role-matrix";
import { cn } from "@/lib/utils";
import { deleteRole } from "./actions";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Roles & permissions" };

export default async function RolesSettingsPage({ searchParams }: { searchParams: Promise<{ role?: string }> }) {
  const { ctx, section, canEdit } = await requireSection("roles");
  const { role: selected } = await searchParams;
  const db = await getDb();
  const list = await db.select().from(roles).where(and(eq(roles.orgId, ctx.orgId), notInArray(roles.key, ["customer", "partner"]))).orderBy(asc(roles.isSystem), asc(roles.name));
  const counts = await db.select({ key: users.roleKey, n: sql<number>`count(*)::int` }).from(users).where(and(eq(users.orgId, ctx.orgId), eq(users.kind, "staff"))).groupBy(users.roleKey);
  const ordered = [...list].sort((a, b) => (a.key === "owner" ? -1 : b.key === "owner" ? 1 : Number(b.isSystem) - Number(a.isSystem) || a.name.localeCompare(b.name)));
  const current = ordered.find((r) => r.id === selected || r.key === selected) ?? ordered.find((r) => r.key !== "owner") ?? ordered[0];
  const userCount = (key: string) => counts.find((c) => c.key === key)?.n ?? 0;

  return (
    <SectionHeader
      section={section}
      canEdit={canEdit}
      actions={
        canEdit ? (
          <Dialog trigger={<><Plus className="size-4" aria-hidden /> New role</>} title="Create a custom role" triggerVariant="primary">
            <NewRoleForm roles={ordered.filter((r) => r.key !== "owner").map((r) => ({ id: r.id, name: r.name }))} />
          </Dialog>
        ) : null
      }
    >
      <Alert tone="warning" className="mb-4">
        Permission changes apply on each user&apos;s next page load or action — no sign-out needed. Server-side checks enforce every permission; hiding a menu item is never the only protection.
      </Alert>
      <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
        <Card className="self-start">
          <ul className="p-2">
            {ordered.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/admin/settings/roles?role=${r.id}`}
                  aria-current={current?.id === r.id ? "page" : undefined}
                  className={cn("flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-sm", current?.id === r.id ? "bg-brand/15 font-semibold ring-1 ring-brand/40" : "hover:bg-surface-2")}
                >
                  <span className="truncate">{r.name}</span>
                  <span className="flex items-center gap-1">
                    {!r.isSystem ? <Badge tone="info">Custom</Badge> : null}
                    <span className="text-xs text-muted">{userCount(r.key)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
        {current ? (
          <Card>
            <CardHeader
              title={current.name}
              description={`${userCount(current.key)} staff member${userCount(current.key) === 1 ? "" : "s"} · key “${current.key}”`}
              actions={
                canEdit && !current.isSystem ? (
                  <ActionButton action={deleteRole} fields={{ id: current.id }} variant="danger" confirm={`Delete the “${current.name}” role?`} redirectTo="/admin/settings/roles">
                    Delete role
                  </ActionButton>
                ) : null
              }
            />
            <CardBody>
              <RoleMatrix key={current.id} role={current} disabled={!canEdit} />
            </CardBody>
          </Card>
        ) : null}
      </div>
    </SectionHeader>
  );
}
