import "server-only";
import { redirect } from "next/navigation";
import { requireStaff, can, type Ctx } from "@/lib/auth/session";
import { PageHeader, Alert } from "@/components/ui/primitives";
import { sectionByKey, type SettingsSection } from "@/components/settings/sections";
import { isOwner } from "@/lib/services/settings-admin";

export function sectionVisible(ctx: Ctx, s: SettingsSection) {
  switch (s.access) {
    case "sensitive":
      return isOwner(ctx) || can(ctx, "settings.approve");
    case "owner":
      return isOwner(ctx);
    case "audit":
      return can(ctx, "audit.view");
    default:
      return true;
  }
}

/** Page guard for a settings section; returns ctx and whether the user may save. */
export async function requireSection(key: string) {
  const section = sectionByKey(key);
  if (!section) redirect("/admin/settings");
  const ctx = await requireStaff("settings.view");
  if (!sectionVisible(ctx, section)) redirect("/admin/forbidden");
  const canEdit = section.access === "update" ? can(ctx, "settings.update") : sectionVisible(ctx, section);
  return { ctx, section, canEdit };
}

export function SectionHeader({ section, canEdit, actions, children }: { section: SettingsSection; canEdit: boolean; actions?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <>
      <PageHeader title={section.label} description={section.description} breadcrumbs={[{ label: "Settings", href: "/admin/settings" }, { label: section.label }]} actions={actions} />
      {!canEdit ? (
        <Alert tone="info" className="mb-4">
          You can view these settings. Changing them requires the Settings → update permission.
        </Alert>
      ) : null}
      {children}
    </>
  );
}
