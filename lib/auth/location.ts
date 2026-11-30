import "server-only";
import { cookies } from "next/headers";
import type { Ctx } from "./session";

export const LOCATION_COOKIE = "tintit_location";

/** The location filter chosen in the top bar, constrained to the user's allowed locations. null = all allowed. */
export async function activeLocationId(ctx: Ctx): Promise<string | null> {
  const v = (await cookies()).get(LOCATION_COOKIE)?.value;
  if (!v || v === "all") return ctx.locationIds && ctx.locationIds.length === 1 ? ctx.locationIds[0] : null;
  if (ctx.locationIds && !ctx.locationIds.includes(v)) return ctx.locationIds[0] ?? null;
  return v;
}

/** Location ids a query should be limited to: the active one, the user's set, or null for unrestricted. */
export async function scopedLocationIds(ctx: Ctx): Promise<string[] | null> {
  const active = await activeLocationId(ctx);
  if (active) return [active];
  return ctx.locationIds;
}
