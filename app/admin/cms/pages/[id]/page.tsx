import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { cmsPages } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { Card, CardBody, CardHeader, Alert, Badge, StatusBadge } from "@/components/ui/primitives";
import { ActionButton } from "@/components/settings/action-button";
import { SectionEditor } from "@/components/cms/section-editor";
import { PageMetaForm } from "@/components/cms/forms";
import { listMediaOptions, pagePath } from "@/lib/services/cms";
import { formatInTz } from "@/lib/dates";
import { titleCase } from "@/lib/utils";
import { deletePageAction, discardDraftAction, publishPageAction, unpublishPageAction } from "../../actions";

export const metadata: Metadata = { title: "Edit page" };

export default async function CmsPageEditor({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff("cms.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [page] = await db.select().from(cmsPages).where(and(eq(cmsPages.id, id), eq(cmsPages.orgId, ctx.orgId))).limit(1);
  if (!page) notFound();
  const tz = (await getSetting(db, ctx.orgId, "regional")).timezone;
  const media = await listMediaOptions(db, ctx.orgId);
  const canEdit = can(ctx, "cms.update");
  const canPublish = can(ctx, "cms.approve");
  const path = pagePath(page.slug);
  const previewHref = `${path}${path.includes("?") ? "&" : "?"}preview=1`;
  const hasDraft = Boolean(page.draftSections);
  const sections = page.draftSections ?? page.sections;

  const publishControls = canPublish ? (
    <>
      {hasDraft || page.status !== "published" ? (
        <ActionButton action={publishPageAction} fields={{ id: page.id }} variant="primary" size="sm" confirm={page.requiresLegalReview ? "This is a legal page. Publish only after a qualified professional has reviewed the text. Publish now?" : "Publish this version to the live website?"}>
          {page.status === "published" ? "Publish changes" : "Publish"}
        </ActionButton>
      ) : null}
      {hasDraft && canEdit ? (
        <ActionButton action={discardDraftAction} fields={{ id: page.id }} variant="ghost" size="sm" confirm="Discard all unpublished changes and go back to the live version?">
          Discard draft
        </ActionButton>
      ) : null}
      {page.status === "published" && page.slug !== "home" ? (
        <ActionButton action={unpublishPageAction} fields={{ id: page.id }} variant="outline" size="sm" confirm="Unpublish this page? Visitors will get “page not found”.">
          Unpublish
        </ActionButton>
      ) : null}
    </>
  ) : (
    <span className="flex h-8 items-center text-xs text-muted">Publishing requires the Website CMS → approve permission</span>
  );

  return (
    <div className="space-y-4">
      <nav aria-label="Breadcrumb" className="text-xs text-muted">
        <Link href="/admin/cms" className="hover:text-fg hover:underline">
          Pages
        </Link>{" "}
        / {page.title}
      </nav>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">{page.title}</h2>
        <StatusBadge status={page.status} />
        {hasDraft ? <Badge tone="warning">Unpublished draft</Badge> : null}
        <Badge>{titleCase(page.kind)}</Badge>
        <span className="font-mono text-xs text-muted">{path}</span>
        {page.publishedAt ? <span className="text-xs text-muted">· published {formatInTz(page.publishedAt, tz)}</span> : null}
      </div>
      {page.requiresLegalReview ? (
        <Alert tone="danger" title="Legal page — requires qualified review">
          This text is a generic draft, not legal advice. Have a qualified professional review it for your business and jurisdiction before relying on it, and keep it consistent with Settings → Legal & policies.
        </Alert>
      ) : null}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <SectionEditor key={`${page.id}:${page.updatedAt.getTime()}`} pageId={page.id} initial={sections} media={media} previewHref={previewHref} canEdit={canEdit} publishControls={publishControls} />
        <div className="space-y-4">
          <Card>
            <CardHeader title="Page settings" description="Title, URL, SEO and navigation" />
            <CardBody>
              <PageMetaForm page={page} media={media} disabled={!canEdit} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="How publishing works" />
            <CardBody className="space-y-2 text-xs text-muted">
              <p>Edits are saved to a private draft. “Preview” opens the draft on the real site (staff only).</p>
              <p>“Publish” copies the saved draft live and records it in the audit log. “Discard draft” returns to the live version.</p>
            </CardBody>
          </Card>
          {page.kind === "custom" && can(ctx, "cms.delete") ? (
            <ActionButton action={deletePageAction} fields={{ id: page.id }} variant="danger" size="sm" confirm={`Delete “${page.title}” permanently?`} redirectTo="/admin/cms">
              Delete page
            </ActionButton>
          ) : null}
        </div>
      </div>
    </div>
  );
}
