import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { blogPosts } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { Card, CardHeader, DataTable, Badge, EmptyState, StatusBadge } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { formatInTz, relativeTime } from "@/lib/dates";

export const metadata: Metadata = { title: "Blog" };

export default async function CmsBlogPage() {
  const ctx = await requireStaff("cms.view");
  const db = await getDb();
  const tz = (await getSetting(db, ctx.orgId, "regional")).timezone;
  const posts = await db.select().from(blogPosts).where(eq(blogPosts.orgId, ctx.orgId)).orderBy(desc(blogPosts.updatedAt));
  return (
    <Card>
      <CardHeader
        title="Blog posts"
        description={`${posts.filter((p) => p.status === "published").length} published · ${posts.filter((p) => p.status === "draft").length} drafts`}
        actions={
          can(ctx, "cms.create") ? (
            <LinkButton href="/admin/cms/blog/new" size="sm">
              <Plus className="size-4" aria-hidden /> New post
            </LinkButton>
          ) : null
        }
      />
      <DataTable
        className="rounded-none border-0"
        rows={posts}
        rowKey={(p) => p.id}
        rowHref={(p) => `/admin/cms/blog/${p.id}`}
        empty={<EmptyState title="No posts yet" description="Helpful, accurate articles answer customer questions and help search visibility." />}
        columns={[
          { key: "t", header: "Title", cell: (p) => <span>{p.title}</span> },
          { key: "s", header: "Status", cell: (p) => <span className="flex gap-1"><StatusBadge status={p.status} />{p.isSample ? <Badge tone="warning">Sample</Badge> : null}</span> },
          { key: "tg", header: "Tags", cell: (p) => <span className="text-xs text-muted">{p.tags.join(", ") || "—"}</span> },
          { key: "p", header: "Published", cell: (p) => <span className="text-xs">{p.publishedAt ? formatInTz(p.publishedAt, tz, "date") : "—"}</span> },
          { key: "u", header: "Updated", cell: (p) => <span className="text-xs text-muted">{relativeTime(p.updatedAt)}</span> },
        ]}
      />
    </Card>
  );
}
