import { NextResponse, type NextRequest } from "next/server";
import { modelsFor } from "@/lib/integrations/vehicle-data";
import { rateLimit } from "@/lib/rate-limit";

/** Model list for the quote wizard (NHTSA vPIC). `models: null` means "type it in". */
export async function GET(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
  const rl = rateLimit(`models:${ip}`, 60, 60);
  if (!rl.ok) return NextResponse.json({ models: null, error: "Too many requests" }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSec ?? 60) } });
  const make = req.nextUrl.searchParams.get("make")?.trim() ?? "";
  const yearRaw = Number(req.nextUrl.searchParams.get("year"));
  const year = Number.isInteger(yearRaw) && yearRaw >= 1950 && yearRaw <= 2100 ? yearRaw : undefined;
  if (!make || make.length > 60) return NextResponse.json({ models: null, error: "Choose a make" }, { status: 400 });
  const models = await modelsFor(make, year);
  return NextResponse.json({ models: models && models.length ? models : null }, { headers: { "Cache-Control": "public, max-age=3600" } });
}
