import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { announcements } from "@/lib/db/schema";
import { requireStaff, can } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { Card, CardHeader, DataTable, Badge, EmptyState } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { ActionButton } from "@/components/settings/action-button";
import { AnnouncementForm } from "@/components/cms/forms";
import { toLocalInput } from "@/components/settings/format";
import { formatInTz } from "@/lib/dates";
import { deleteAnnouncement } from "../actions";

export const metadata: Metadata = { title: "Announcements" };

export default async function CmsAnnouncementsPage() {
  const ctx = await requireStaff("cms.view");
  const db = await getDb();
  const tz = (await getSetting(db, ctx.orgId, "regional")).timezone;
  const rows = await db.select().from(announcements).where(eq(announcements.orgId, ctx.orgId)).orderBy(asc(announcements.startsAt));
  const now = new Date();
  const live = (a: (typeof rows)[number]) => a.isActive && (!a.startsAt || a.startsAt <= now) && (!a.endsAt || a.endsAt > now);
  return (
    <Card>
      <CardHeader
        title="Announcement bar"
        description="A short message at the top of every website page. The first live announcement is shown."
        actions={
          can(ctx, "cms.create") ? (
            <Dialog trigger={<><Plus className="size-4" aria-hidden /> New announcement</>} title="New announcement" triggerVariant="primary" size="lg">
              <AnnouncementForm />
            </Dialog>
          ) : null
        }
      />
      <DataTable
        className="rounded-none border-0"
        rows={rows}
        rowKey={(a) => a.id}
        empty={<EmptyState title="No announcements" />}
        columns={[
          { key: "m", header: "Message", cell: (a) => <div className="max-w-lg"><p className="text-sm">{a.message}</p>{a.linkUrl ? <p className="text-xs text-muted">{a.linkLabel ?? "Link"} → {a.linkUrl}</p> : null}</div> },
          { key: "w", header: "Window", cell: (a) => <span className="text-xs">{a.startsAt ? formatInTz(a.startsAt, tz, "short") : "Now"} → {a.endsAt ? formatInTz(a.endsAt, tz, "short") : "No end"}</span> },
          { key: "s", header: "Status", cell: (a) => (live(a) ? <Badge tone="success">Live</Badge> : a.isActive ? <Badge tone="info">Scheduled / ended</Badge> : <Badge>Off</Badge>) },
          {
            key: "x",
            header: "",
            className: "text-right",
            cell: (a) => (
              <span className="flex justify-end gap-2">
                {can(ctx, "cms.update") ? (
                  <Dialog trigger="Edit" title="Edit announcement" triggerSize="xs" size="lg">
                    <AnnouncementForm a={{ ...a, startsLocal: toLocalInput(a.startsAt, tz), endsLocal: toLocalInput(a.endsAt, tz) }} />
                  </Dialog>
                ) : null}
                {can(ctx, "cms.delete") ? (
                  <ActionButton action={deleteAnnouncement} fields={{ id: a.id }} variant="ghost" confirm="Delete this announcement?">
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
