import type { Metadata } from "next";
import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { messageTemplates } from "@/lib/db/schema";
import { Card, CardBody, CardHeader, Badge, EmptyState } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { ActionButton } from "@/components/settings/action-button";
import { TemplateEditor } from "@/components/settings/template-editor";
import { cn } from "@/lib/utils";
import { deleteMessageTemplate } from "./actions";
import { requireSection, SectionHeader } from "../guard";

export const metadata: Metadata = { title: "Notification templates" };

export default async function TemplatesSettingsPage({ searchParams }: { searchParams: Promise<{ id?: string; new?: string }> }) {
  const { ctx, section, canEdit } = await requireSection("templates");
  const sp = await searchParams;
  const db = await getDb();
  const list = await db.select().from(messageTemplates).where(eq(messageTemplates.orgId, ctx.orgId)).orderBy(asc(messageTemplates.category), asc(messageTemplates.name), asc(messageTemplates.channel));
  const selected = sp.new ? null : (list.find((t) => t.id === sp.id) ?? list[0] ?? null);
  const showNew = Boolean(sp.new) || list.length === 0;
  const current = selected;
  return (
    <SectionHeader
      section={section}
      canEdit={canEdit}
      actions={
        canEdit ? (
          <LinkButton href="/admin/settings/templates?new=1" size="sm">
            <Plus className="size-4" aria-hidden /> New template
          </LinkButton>
        ) : null
      }
    >
      <div className="grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        <Card className="self-start">
          {list.length === 0 ? (
            <CardBody>
              <EmptyState title="No templates" description="Create your first email or SMS template." />
            </CardBody>
          ) : (
            <ul className="max-h-[70vh] overflow-y-auto p-2 scroll-thin">
              {list.map((t) => (
                <li key={t.id}>
                  <Link href={`/admin/settings/templates?id=${t.id}`} aria-current={!showNew && current?.id === t.id ? "page" : undefined} className={cn("block rounded-lg px-2.5 py-2", !showNew && current?.id === t.id ? "bg-brand/15 ring-1 ring-brand/40" : "hover:bg-surface-2")}>
                    <span className="flex items-center justify-between gap-2 text-sm font-medium">
                      <span className="truncate">{t.name}</span>
                      <Badge tone={t.channel === "sms" ? "info" : "neutral"}>{t.channel.toUpperCase()}</Badge>
                    </span>
                    <span className="mt-0.5 flex items-center gap-1 text-xs text-muted">
                      <span className="font-mono">{t.key}</span>
                      {t.category === "marketing" ? <Badge tone="warning">Marketing</Badge> : null}
                      {!t.isActive ? <Badge>Inactive</Badge> : null}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          {showNew ? (
            <>
              <CardHeader title="New template" />
              <CardBody>{canEdit ? <TemplateEditor /> : <p className="text-sm text-muted">You do not have permission to create templates.</p>}</CardBody>
            </>
          ) : current ? (
            <>
              <CardHeader
                title={current.name}
                description={`${current.channel === "sms" ? "SMS" : "Email"} · ${current.category} · key ${current.key}`}
                actions={
                  canEdit ? (
                    <ActionButton action={deleteMessageTemplate} fields={{ id: current.id }} variant="ghost" confirm={`Delete “${current.name}” (${current.channel})?`} redirectTo="/admin/settings/templates">
                      Delete
                    </ActionButton>
                  ) : null
                }
              />
              <CardBody>
                <TemplateEditor key={current.id} template={current} disabled={!canEdit} />
              </CardBody>
            </>
          ) : null}
        </Card>
      </div>
    </SectionHeader>
  );
}
