import { and, eq } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import { files, mediaAssets } from "@/lib/db/schema";
import { ALLOWED_MIME, MAX_UPLOAD_BYTES, putObject, sniffMime } from "@/lib/integrations/storage";
import { badRequest } from "@/lib/errors";

/**
 * Private uploads (job photos, receipts, claim photos, documents). Files are
 * served only through /api/files/[id] after an authorization check.
 */
export async function saveUpload(
  db: DbOrTx,
  input: {
    orgId: string;
    userId?: string | null;
    entityType: "job" | "customer" | "warranty_claim" | "expense" | "inspection" | "property" | "estimate" | "vehicle";
    entityId: string;
    file: File;
    kind?: (typeof files.$inferInsert)["kind"];
    stage?: string | null;
    visibility?: "internal" | "customer";
    caption?: string | null;
  },
) {
  if (!input.file || input.file.size === 0) throw badRequest("Choose a file to upload.");
  if (input.file.size > MAX_UPLOAD_BYTES) throw badRequest("Files must be 10 MB or smaller.");
  const buf = Buffer.from(await input.file.arrayBuffer());
  const mime = sniffMime(buf);
  if (!mime || !ALLOWED_MIME[mime]) throw badRequest("Only JPG, PNG, WEBP, HEIC images and PDF files are allowed.");
  const storagePath = await putObject(input.orgId, input.entityType, buf, mime);
  const [row] = await db
    .insert(files)
    .values({
      orgId: input.orgId,
      entityType: input.entityType,
      entityId: input.entityId,
      kind: input.kind ?? (mime === "application/pdf" ? "document" : "photo"),
      stage: input.stage ?? null,
      storagePath,
      filename: input.file.name.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "upload",
      mime,
      sizeBytes: buf.length,
      caption: input.caption ?? null,
      visibility: input.visibility ?? "internal",
      uploadedBy: input.userId ?? null,
    })
    .returning();
  return row;
}

export async function filesFor(db: DbOrTx, orgId: string, entityType: string, entityId: string, opts: { customerVisibleOnly?: boolean } = {}) {
  const rows = await db.select().from(files).where(and(eq(files.orgId, orgId), eq(files.entityType, entityType), eq(files.entityId, entityId)));
  return opts.customerVisibleOnly ? rows.filter((f) => f.visibility === "customer") : rows;
}

/** Public website media (CMS images). Served by /api/media/[id]; images only. */
export async function saveMedia(db: DbOrTx, input: { orgId: string; userId?: string | null; file: File; alt: string; folder?: string; license?: string | null }) {
  if (!input.alt.trim()) throw badRequest("Alt text is required for accessibility.");
  if (input.file.size > MAX_UPLOAD_BYTES) throw badRequest("Images must be 10 MB or smaller.");
  const buf = Buffer.from(await input.file.arrayBuffer());
  const mime = sniffMime(buf);
  if (!mime || !mime.startsWith("image/") || mime === "image/heic") throw badRequest("Upload a JPG, PNG or WEBP image.");
  const storagePath = await putObject(input.orgId, "media", buf, mime);
  const [row] = await db
    .insert(mediaAssets)
    .values({ orgId: input.orgId, folder: input.folder ?? "general", filename: input.file.name.slice(0, 120), url: "pending", alt: input.alt.trim(), mime, sizeBytes: buf.length, license: input.license ?? null, uploadedBy: input.userId ?? null })
    .returning();
  const url = `/api/media/${row.id}`;
  await db.update(mediaAssets).set({ url, filename: `${row.filename}|${storagePath}` }).where(eq(mediaAssets.id, row.id));
  return { ...row, url };
}
