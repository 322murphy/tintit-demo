import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { mediaAssets } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { Card, CardHeader, CardBody, Badge, EmptyState } from "@/components/ui/primitives";
import { ActionButton } from "@/components/settings/action-button";
import { CopyUrlButton, MediaUploadForm } from "@/components/cms/forms";
import { mediaUsage } from "@/lib/services/cms";
import { relativeTime } from "@/lib/dates";
import { deleteMediaAction } from "../actions";

export const metadata: Metadata = { title: "Media library" };

function size(bytes: number) {
  if (!bytes) return "—";
  return bytes > 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.round(bytes / 1000)} KB`;
}

export default async function CmsMediaPage({ searchParams }: { searchParams: Promise<{ folder?: string }> }) {
  const ctx = await requireStaff("cms.view");
  const { folder } = await searchParams;
  const db = await getDb();
  const all = await db.select().from(mediaAssets).where(eq(mediaAssets.orgId, ctx.orgId)).orderBy(desc(mediaAssets.createdAt));
  const folders = Array.from(new Set(all.map((m) => m.folder))).sort();
  const rows = folder ? all.filter((m) => m.folder === folder) : all;
  const usage = new Map<string, string[]>();
  for (const m of rows) usage.set(m.id, await mediaUsage(db, ctx.orgId, m.url));
  return (
    <div className="space-y-4">
      {can(ctx, "cms.create") ? (
        <Card>
          <CardHeader title="Upload an image" description="Images are checked by file signature, stored privately and served at a stable public URL." />
          <CardBody>
            <MediaUploadForm folders={folders} />
          </CardBody>
        </Card>
      ) : null}
      <Card>
        <CardHeader
          title="Media library"
          description={`${all.length} images`}
          actions={
            <nav className="flex flex-wrap gap-1" aria-label="Folders">
              <a href="/admin/cms/media" className={`rounded-full px-2.5 py-1 text-xs ${!folder ? "bg-brand text-brand-ink" : "bg-surface-3 text-muted hover:text-fg"}`}>
                All
              </a>
              {folders.map((f) => (
                <a key={f} href={`/admin/cms/media?folder=${encodeURIComponent(f)}`} className={`rounded-full px-2.5 py-1 text-xs ${folder === f ? "bg-brand text-brand-ink" : "bg-surface-3 text-muted hover:text-fg"}`}>
                  {f}
                </a>
              ))}
            </nav>
          }
        />
        <CardBody>
          {rows.length === 0 ? (
            <EmptyState title="No images yet" description="Upload your own photos — avoid stock images that misrepresent your work." />
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {rows.map((m) => {
                const used = usage.get(m.id) ?? [];
                return (
                  <li key={m.id} className="overflow-hidden rounded-xl border border-border">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={m.url} alt={m.alt} className="aspect-video w-full bg-surface-2 object-cover" loading="lazy" />
                    <div className="space-y-1.5 p-3 text-xs">
                      <p className="truncate font-medium text-fg" title={m.filename.split("|")[0]}>
                        {m.filename.split("|")[0]}
                      </p>
                      <p className="text-muted">{m.alt || <span className="text-danger">Missing alt text</span>}</p>
                      <p className="text-faint">
                        {m.folder} · {size(m.sizeBytes)} · {relativeTime(m.createdAt)}
                      </p>
                      {m.license ? <p className="text-faint">License: {m.license}</p> : null}
                      {used.length ? (
                        <p title={used.join("\n")}>
                          <Badge tone="info">Used in {used.length} place{used.length === 1 ? "" : "s"}</Badge>
                        </p>
                      ) : (
                        <p>
                          <Badge>Unused</Badge>
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2 pt-1">
                        <CopyUrlButton url={m.url} />
                        {can(ctx, "cms.delete") ? (
                          used.length ? (
                            <span className="self-center text-faint">In use — can&apos;t delete</span>
                          ) : (
                            <ActionButton action={deleteMediaAction} fields={{ id: m.id }} variant="ghost" confirm="Delete this image permanently?">
                              Delete
                            </ActionButton>
                          )
                        ) : null}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
