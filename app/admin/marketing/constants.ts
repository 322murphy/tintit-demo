/** Shared marketing vocabulary (plain module so server and client can import it). */

export const CAMPAIGN_KINDS = [
  { value: "seasonal", label: "Seasonal" },
  { value: "reactivation", label: "Reactivation" },
  { value: "fleet", label: "Fleet & dealer" },
  { value: "residential_nurture", label: "Residential nurture" },
  { value: "commercial_nurture", label: "Commercial nurture" },
  { value: "referral", label: "Referral" },
  { value: "promotional", label: "Promotional" },
];

export const CAMPAIGN_VARIABLES = ["firstName", "customerName", "companyName", "companyPhone", "quoteUrl", "bookUrl", "portalUrl", "reviewUrl", "code"];

export type Segment = {
  customerTypes?: string[];
  tag?: string;
  locationId?: string;
  lastJobBefore?: string;
  noJobMonths?: number;
  fleetOnly?: boolean;
  openLeads?: "any" | "residential" | "commercial";
};

/** Accepts stored JSON (including the legacy `{ type: "all_marketing_email" }`) and returns a clean segment. */
export function normalizeSegment(raw: unknown): Segment {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const seg: Segment = {};
  if (Array.isArray(r.customerTypes)) seg.customerTypes = r.customerTypes.filter((x): x is string => typeof x === "string" && x.length > 0);
  if (typeof r.tag === "string" && r.tag.trim()) seg.tag = r.tag.trim();
  if (typeof r.locationId === "string" && /^[0-9a-f-]{36}$/.test(r.locationId)) seg.locationId = r.locationId;
  if (typeof r.lastJobBefore === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.lastJobBefore)) seg.lastJobBefore = r.lastJobBefore;
  const months = Number(r.noJobMonths);
  if (Number.isInteger(months) && months > 0 && months <= 120) seg.noJobMonths = months;
  if (r.fleetOnly === true || r.fleetOnly === "true") seg.fleetOnly = true;
  if (r.openLeads === "any" || r.openLeads === "residential" || r.openLeads === "commercial") seg.openLeads = r.openLeads;
  if (!seg.customerTypes?.length) delete seg.customerTypes;
  return seg;
}

export function describeSegment(seg: Segment, locationName?: (id: string) => string | undefined) {
  const parts: string[] = [];
  if (seg.customerTypes?.length) parts.push(`type: ${seg.customerTypes.join(", ")}`);
  if (seg.tag) parts.push(`tag “${seg.tag}”`);
  if (seg.locationId) parts.push(`location: ${locationName?.(seg.locationId) ?? "selected"}`);
  if (seg.lastJobBefore) parts.push(`last job before ${seg.lastJobBefore}`);
  if (seg.noJobMonths) parts.push(`no job in ${seg.noJobMonths} months`);
  if (seg.fleetOnly) parts.push("fleet & dealer accounts");
  if (seg.openLeads) parts.push(seg.openLeads === "any" ? "open leads" : `open ${seg.openLeads} leads`);
  return parts.length ? parts.join(" · ") : "All customers who opted in";
}
