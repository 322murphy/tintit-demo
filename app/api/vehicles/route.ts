import { NextResponse } from "next/server";
import { fetchMakesForYear, fetchModels, yearOptions } from "@/lib/integrations/nhtsa";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const year = Number(searchParams.get("year"));
  const make = searchParams.get("make");
  if (!year) return NextResponse.json({ years: yearOptions() });
  if (!make) return NextResponse.json({ makes: await fetchMakesForYear(year) });
  return NextResponse.json({ models: await fetchModels(year, make) });
}
