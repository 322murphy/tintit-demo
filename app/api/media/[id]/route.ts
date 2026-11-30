import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { mediaAssets } from "@/lib/db/schema";
import { readObject } from "@/lib/integrations/storage";

/** Public CMS media (website images only — never customer files). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const db = await getDb();
  const [m] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, id)).limit(1);
  const storagePath = m?.filename.split("|")[1];
  if (!m || !storagePath) return new Response("Not found", { status: 404 });
  const buf = await readObject(storagePath);
  if (!buf) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(buf), { headers: { "Content-Type": m.mime, "Cache-Control": "public, max-age=86400, immutable", "X-Content-Type-Options": "nosniff" } });
}
