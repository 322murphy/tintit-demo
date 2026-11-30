import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { faqs } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { Card, CardHeader, DataTable, Badge, EmptyState } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { ActionButton } from "@/components/settings/action-button";
import { FaqForm } from "@/components/cms/forms";
import { titleCase } from "@/lib/utils";
import { deleteFaq } from "../actions";

export const metadata: Metadata = { title: "FAQs" };

export default async function CmsFaqsPage() {
  const ctx = await requireStaff("cms.view");
  const db = await getDb();
  const rows = await db.select().from(faqs).where(eq(faqs.orgId, ctx.orgId)).orderBy(asc(faqs.category), asc(faqs.position));
  const categories = Array.from(new Set(rows.map((r) => r.category)));
  const canEdit = can(ctx, "cms.update");
  return (
    <Card>
      <CardHeader
        title="Frequently asked questions"
        description="Published FAQs appear on the website; approved ones also power the website assistant."
        actions={
          can(ctx, "cms.create") ? (
            <Dialog trigger={<><Plus className="size-4" aria-hidden /> Add FAQ</>} title="Add an FAQ" triggerVariant="primary">
              <FaqForm categories={categories} />
            </Dialog>
          ) : null
        }
      />
      <DataTable
        className="rounded-none border-0"
        rows={rows}
        rowKey={(r) => r.id}
        empty={<EmptyState title="No FAQs yet" />}
        columns={[
          { key: "c", header: "Category", cell: (r) => <Badge>{titleCase(r.category)}</Badge> },
          { key: "q", header: "Question", cell: (r) => <div className="max-w-xl"><p className="font-medium">{r.question}</p><p className="line-clamp-2 text-xs text-muted">{r.answer}</p></div> },
          { key: "o", header: "Order", className: "tabular", cell: (r) => r.position },
          { key: "s", header: "Status", cell: (r) => <span className="flex flex-wrap gap-1">{r.isPublished ? <Badge tone="success">Published</Badge> : <Badge>Hidden</Badge>}{r.approvedForAssistant ? <Badge tone="info">Assistant</Badge> : null}</span> },
          {
            key: "a",
            header: "",
            className: "text-right",
            cell: (r) => (
              <span className="flex justify-end gap-2">
                {canEdit ? (
                  <Dialog trigger="Edit" title="Edit FAQ" triggerSize="xs">
                    <FaqForm faq={r} categories={categories} />
                  </Dialog>
                ) : null}
                {can(ctx, "cms.delete") ? (
                  <ActionButton action={deleteFaq} fields={{ id: r.id }} variant="ghost" confirm="Delete this FAQ?">
                    Delete
                  </ActionButton>
                ) : null}
              </span>
            ),
          },
        ]}
      />
    </Card>
  );
}
