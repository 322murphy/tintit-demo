import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { blogPosts } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { Card, CardBody, Badge, StatusBadge } from "@/components/ui/primitives";
import { ActionButton } from "@/components/settings/action-button";
import { BlogForm } from "@/components/cms/forms";
import { listMediaOptions } from "@/lib/services/cms";
import { deleteBlogPost } from "../../actions";

export const metadata: Metadata = { title: "Edit post" };

export default async function BlogEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff("cms.view");
  const { id } = await params;
  const db = await getDb();
  const media = await listMediaOptions(db, ctx.orgId);
  const isNew = id === "new";
  if (isNew && !can(ctx, "cms.create")) redirect("/admin/forbidden");
  if (!isNew && !/^[0-9a-f-]{36}$/.test(id)) notFound();
  const post = isNew ? undefined : (await db.select().from(blogPosts).where(and(eq(blogPosts.id, id), eq(blogPosts.orgId, ctx.orgId))).limit(1))[0];
  if (!isNew && !post) notFound();
  const canEdit = isNew ? can(ctx, "cms.create") : can(ctx, "cms.update");
  return (
    <div className="space-y-4">
      <nav aria-label="Breadcrumb" className="text-xs text-muted">
        <Link href="/admin/cms/blog" className="hover:text-fg hover:underline">
          Blog
        </Link>{" "}
        / {post?.title ?? "New post"}
      </nav>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">{post?.title ?? "New post"}</h2>
        {post ? <StatusBadge status={post.status} /> : null}
        {post?.isSample ? <Badge tone="warning">Sample</Badge> : null}
        {post?.status === "published" ? (
          <a href={`/blog/${post.slug}`} target="_blank" rel="noopener noreferrer" className="text-xs underline">
            View live
          </a>
        ) : null}
      </div>
      <Card>
        <CardBody>
          <fieldset disabled={!canEdit}>
            <BlogForm key={post?.id ?? "new"} post={post} media={media} canPublish={can(ctx, "cms.approve")} />
          </fieldset>
        </CardBody>
      </Card>
      {post && can(ctx, "cms.delete") ? (
        <ActionButton action={deleteBlogPost} fields={{ id: post.id }} variant="danger" size="sm" confirm={`Delete “${post.title}” permanently?`} redirectTo="/admin/cms/blog">
          Delete post
        </ActionButton>
      ) : null}
    </div>
  );
}
