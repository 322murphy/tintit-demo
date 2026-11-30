import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { getPublicOrg } from "@/lib/services/core";
import { resolveVehicleClass } from "@/lib/services/catalog";
import { bodyClassToVehicleClass, decodeVin } from "@/lib/integrations/vehicle-data";
import { rateLimit } from "@/lib/rate-limit";

export async function GET(req: NextRequest, { params }: { params: Promise<{ vin: string }> }) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
  const rl = rateLimit(`vin:${ip}`, 20, 60);
  if (!rl.ok) return NextResponse.json({ ok: false, error: "Too many lookups — please wait a minute." }, { status: 429 });
  const { vin } = await params;
  const clean = decodeURIComponent(vin).trim().toUpperCase();
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(clean)) return NextResponse.json({ ok: false, error: "A VIN is 17 letters and numbers (no I, O or Q)." }, { status: 400 });
  const vehicle = await decodeVin(clean);
  if (!vehicle) return NextResponse.json({ ok: false, error: "We couldn't decode that VIN right now — enter your vehicle below." }, { status: 200 });
  const db = await getDb();
  const org = await getPublicOrg(db);
  const suggestedClassId = await resolveVehicleClass(db, org.id, vehicle.make, vehicle.model, bodyClassToVehicleClass(vehicle.bodyClass));
  return NextResponse.json({ ok: true, vehicle, suggestedClassId });
}
