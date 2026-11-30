import type { Metadata } from "next";
import { cookies } from "next/headers";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { notifications } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { activeLocationId } from "@/lib/auth/location";
import { getLocations } from "@/lib/services/core";
import { getSetting } from "@/lib/settings";
import { NAV, QUICK_CREATE } from "@/lib/nav";
import { Sidebar } from "@/components/admin/sidebar";
import { Topbar } from "@/components/admin/topbar";
import { DemoRibbon } from "@/components/demo-ribbon";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: { default: "Dashboard", template: "%s · TINT it OS" }, robots: { index: false, follow: false }, manifest: "/manifest.webmanifest" };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireStaff();
  const db = await getDb();
  const jar = await cookies();
  const theme = jar.get("tintit_theme")?.value === "dark" ? "dark" : "light";
  const collapsed = jar.get("tintit_sidebar")?.value === "1";
  const company = await getSetting(db, ctx.orgId, "company");
  const locations = await getLocations(db, ctx.orgId, { activeOnly: true, ids: ctx.locationIds });
  const active = await activeLocationId(ctx);

  const mine = or(eq(notifications.userId, ctx.userId), and(isNull(notifications.userId), inArray(notifications.roleKey, [ctx.roleKey])));
  const notes = await db.select().from(notifications).where(and(eq(notifications.orgId, ctx.orgId), mine)).orderBy(desc(notifications.createdAt)).limit(8);
  const [{ n: unread }] = await db.select({ n: sql<number>`count(*)::int` }).from(notifications).where(and(eq(notifications.orgId, ctx.orgId), mine, isNull(notifications.readAt)));

  const nav = NAV.filter((i) => can(ctx, i.perm)).map(({ href, label, icon, group }) => ({ href, label, icon, group }));
  const quick = QUICK_CREATE.filter((q) => can(ctx, q.perm)).map(({ href, label }) => ({ href, label }));

  return (
    <div id="admin-root" className={cn("min-h-screen bg-bg text-fg", theme === "dark" && "dark")}>
      <DemoRibbon />
      <div className="flex">
        <Sidebar items={nav} companyName={company.name} collapsedDefault={collapsed} />
        <div className="min-w-0 flex-1">
          <Topbar
            user={{ name: ctx.name, roleName: ctx.roleName, email: ctx.email }}
            theme={theme}
            quickCreate={quick}
            locations={locations.map((l) => ({ id: l.id, name: l.name }))}
            activeLocationId={active}
            notifications={notes.map((n) => ({ id: n.id, title: n.title, body: n.body, link: n.link, createdAt: n.createdAt.toISOString(), read: Boolean(n.readAt) }))}
            unread={unread}
          />
          <main id="main" className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
