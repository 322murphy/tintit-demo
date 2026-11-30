import type { Metadata } from "next";
import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { cmsPages } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { Card, CardHeader, CardBody, EmptyState, Alert } from "@/components/ui/primitives";
import { NavItemForm } from "@/components/cms/forms";
import { pagePath } from "@/lib/services/cms";

export const metadata: Metadata = { title: "Navigation" };

export default async function CmsNavigationPage() {
  const ctx = await requireStaff("cms.view");
  const db = await getDb();
  const pages = await db.select().from(cmsPages).where(eq(cmsPages.orgId, ctx.orgId)).orderBy(asc(cmsPages.navPosition), asc(cmsPages.title));
  const published = pages.filter((p) => p.status === "published");
  const inNav = published.filter((p) => p.showInNav).sort((a, b) => a.navPosition - b.navPosition);
  const drafts = pages.filter((p) => p.status !== "published");
  const canEdit = can(ctx, "cms.update");
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
      <Card>
        <CardHeader title="Menu items" description="Tick the published pages to show in the website menu; lower positions come first." />
        <CardBody>
          {published.length === 0 ? (
            <EmptyState title="No published pages" />
          ) : canEdit ? (
            <div className="divide-y divide-border">
              <div className="hidden grid-cols-[1fr_200px_90px_auto] gap-2 pb-2 text-xs font-medium uppercase tracking-wide text-muted sm:grid">
                <span>Page</span>
                <span>Menu label</span>
                <span>Position</span>
                <span />
              </div>
              {published.map((p) => (
                <div key={p.id} className="py-2">
                  <NavItemForm page={p} />
                </div>
              ))}
            </div>
          ) : (
            <ul className="text-sm">
              {inNav.map((p) => (
                <li key={p.id}>{p.navLabel || p.title}</li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
      <div className="space-y-4">
        <Card>
          <CardHeader title="Current menu" />
          <CardBody>
            {inNav.length ? (
              <ol className="space-y-1 text-sm">
                {inNav.map((p) => (
                  <li key={p.id} className="flex justify-between gap-2">
                    <span>{p.navLabel || p.title}</span>
                    <span className="font-mono text-xs text-muted">{pagePath(p.slug)}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-muted">No pages in the menu. The site falls back to its built-in links.</p>
            )}
          </CardBody>
        </Card>
        {drafts.length ? (
          <Alert tone="info">
            Unpublished pages can&apos;t appear in the menu:{" "}
            {drafts.map((p, i) => (
              <span key={p.id}>
                {i > 0 ? ", " : ""}
                <Link href={`/admin/cms/pages/${p.id}`} className="underline">
                  {p.title}
                </Link>
              </span>
            ))}
          </Alert>
        ) : null}
      </div>
    </div>
  );
}
