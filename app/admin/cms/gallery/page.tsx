import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { galleryItems } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { Card, CardHeader, CardBody, Badge, EmptyState } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { ActionButton } from "@/components/settings/action-button";
import { GalleryForm } from "@/components/cms/forms";
import { listMediaOptions } from "@/lib/services/cms";
import { titleCase } from "@/lib/utils";
import { deleteGalleryItem } from "../actions";

export const metadata: Metadata = { title: "Gallery" };

export default async function CmsGalleryPage() {
  const ctx = await requireStaff("cms.view");
  const db = await getDb();
  const rows = await db.select().from(galleryItems).where(eq(galleryItems.orgId, ctx.orgId)).orderBy(asc(galleryItems.position));
  const media = await listMediaOptions(db, ctx.orgId);
  return (
    <Card>
      <CardHeader
        title="Gallery"
        description="Your real work. Every image needs descriptive alt text."
        actions={
          can(ctx, "cms.create") ? (
            <Dialog trigger={<><Plus className="size-4" aria-hidden /> Add item</>} title="Add a gallery item" triggerVariant="primary" size="lg">
              <GalleryForm media={media} nextPosition={rows.length + 1} />
            </Dialog>
          ) : null
        }
      />
      <CardBody>
        {rows.length === 0 ? (
          <EmptyState title="No gallery items" description="Upload photos in Media, then add them here." />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {rows.map((g) => (
              <li key={g.id} className="overflow-hidden rounded-xl border border-border">
                <div className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={g.imageUrl} alt={g.alt} className="aspect-[4/3] w-full object-cover" loading="lazy" />
                  {g.beforeImageUrl ? <Badge tone="info" className="absolute left-2 top-2">Before/after</Badge> : null}
                </div>
                <div className="space-y-2 p-3">
                  <p className="text-sm font-medium">{g.title}</p>
                  <p className="flex flex-wrap gap-1">
                    <Badge>{titleCase(g.category)}</Badge>
                    {g.isPublished ? <Badge tone="success">Published</Badge> : <Badge>Hidden</Badge>}
                    {g.isSample ? <Badge tone="warning">Sample</Badge> : null}
                  </p>
                  {!g.alt ? <p className="text-xs text-danger">Missing alt text</p> : null}
                  <div className="flex gap-2">
                    {can(ctx, "cms.update") ? (
                      <Dialog trigger="Edit" title={`Edit ${g.title}`} triggerSize="xs" size="lg">
                        <GalleryForm item={g} media={media} />
                      </Dialog>
                    ) : null}
                    {can(ctx, "cms.delete") ? (
                      <ActionButton action={deleteGalleryItem} fields={{ id: g.id }} variant="ghost" confirm={`Remove “${g.title}” from the gallery?`}>
                        Delete
                      </ActionButton>
                    ) : null}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
