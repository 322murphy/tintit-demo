import { NextResponse } from "next/server";
import { getOpenSlots } from "@/lib/actions/appointments";
import { isDbConfigured } from "@/lib/db";

export async function GET(req: Request) {
  if (!isDbConfigured()) return NextResponse.json({ slots: [], error: "Database not configured" });
  const date = new URL(req.url).searchParams.get("date") ?? new Date().toISOString().slice(0, 10);
  const slots = await getOpenSlots(date);
  return NextResponse.json({
    slots: slots.map((s) => ({
      startsAt: s.startsAt.toISOString(),
      endsAt: s.endsAt.toISOString(),
      bayId: s.bayId,
      installerEmployeeId: s.installerEmployeeId,
    })),
  });
}
