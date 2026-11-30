import { requireStaff } from "@/lib/auth/session";
import { SETTINGS_SECTIONS } from "@/components/settings/sections";
import { SettingsNav } from "@/components/settings/section-nav";
import { sectionVisible } from "./guard";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireStaff("settings.view");
  const items = SETTINGS_SECTIONS.filter((s) => sectionVisible(ctx, s)).map(({ key, label, group }) => ({ key, label, group }));
  return (
    <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
      <aside className="lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto lg:pr-1 scroll-thin">
        <SettingsNav items={items} />
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
