import "server-only";
import type { DbOrTx } from "@/lib/db";
import type { Ctx } from "@/lib/auth/session";
import { scopedLocationIds } from "@/lib/auth/location";
import { getLocations, orgTimezone } from "@/lib/services/core";
import { resolvePeriod, SERVICE_CATEGORIES, type DashFilters, type ResolvedPeriod, type ServiceCategory } from "@/lib/services/dashboard";

type Params = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/**
 * Turns query params + the signed-in user into dashboard/report filters. The
 * location param can only narrow the user's allowed (and top-bar selected) scope.
 */
export async function resolveFilters(db: DbOrTx, ctx: Ctx, params: Params, opts: { defaultRange?: string } = {}) {
  const tz = await orgTimezone(db, ctx.orgId);
  const scoped = await scopedLocationIds(ctx);
  const allowed = await getLocations(db, ctx.orgId, { ids: scoped });
  const locParam = str(params.location);
  const locationIds = locParam && allowed.some((l) => l.id === locParam) ? [locParam] : scoped;
  const catParam = str(params.category);
  const category = SERVICE_CATEGORIES.some((c) => c.value === catParam) ? (catParam as ServiceCategory) : null;
  const employeeId = str(params.employee);
  const validEmployee = employeeId && /^[0-9a-f-]{36}$/i.test(employeeId) ? employeeId : null;
  const period: ResolvedPeriod = resolvePeriod(str(params.range) ?? opts.defaultRange, str(params.from), str(params.to), tz);
  const filters: DashFilters = { orgId: ctx.orgId, locationIds, category, employeeId: validEmployee, tz };
  return {
    tz,
    filters,
    period,
    locationOptions: allowed.map((l) => ({ value: l.id, label: l.name })),
    locationParam: locParam && allowed.some((l) => l.id === locParam) ? locParam : "",
    locationLabel: locationIds === null ? "All locations" : allowed.filter((l) => locationIds.includes(l.id)).map((l) => l.name).join(", ") || "No locations",
  };
}
