import fs from "node:fs/promises";
import path from "node:path";
import { randomToken } from "@/lib/auth/crypto";

/**
 * Private file storage. "local" writes under ./data/uploads (never publicly
 * served; files stream through /api/files/[id] after an authorization check).
 * "supabase" uploads to a private bucket and serves short-lived signed URLs.
 */

export const ALLOWED_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "application/pdf": "pdf",
};
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

function driver() {
  return process.env.STORAGE_DRIVER === "supabase" && process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY ? "supabase" : "local";
}

const localRoot = () => path.resolve(process.cwd(), "data", "uploads");

/** Validates by magic bytes, not just the browser-supplied type. */
export function sniffMime(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.subarray(0, 4).toString() === "RIFF" && buf.subarray(8, 12).toString() === "WEBP") return "image/webp";
  if (buf.subarray(4, 12).toString().startsWith("ftyphei") || buf.subarray(4, 12).toString().startsWith("ftypmif")) return "image/heic";
  if (buf.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  return null;
}

export async function putObject(orgId: string, folder: string, buf: Buffer, mime: string) {
  const ext = ALLOWED_MIME[mime];
  if (!ext) throw new Error("Unsupported file type");
  const key = `${orgId}/${folder}/${new Date().toISOString().slice(0, 7)}/${randomToken(12)}.${ext}`;
  if (driver() === "supabase") {
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/${process.env.SUPABASE_STORAGE_BUCKET ?? "tintit-private"}/${key}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`, "Content-Type": mime, "x-upsert": "false" },
      body: new Uint8Array(buf),
    });
    if (!res.ok) throw new Error(`Storage upload failed (${res.status})`);
    return `supabase:${key}`;
  }
  const full = path.join(localRoot(), key);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, buf);
  return `local:${key}`;
}

export async function readObject(storagePath: string): Promise<Buffer | null> {
  const [kind, key] = storagePath.split(/:(.+)/);
  if (!key || key.includes("..")) return null;
  if (kind === "local") return fs.readFile(path.join(localRoot(), key)).catch(() => null);
  if (kind === "supabase") {
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/${process.env.SUPABASE_STORAGE_BUCKET ?? "tintit-private"}/${key}`, {
      headers: { Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` },
    });
    return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
  }
  return null;
}
