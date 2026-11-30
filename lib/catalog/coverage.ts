/**
 * Physical glass areas of a vehicle. These are not business data (prices,
 * labor and availability live in the database); they are the vocabulary the
 * pricing engine, visualizer and job sheets share.
 */
export const COVERAGE = [
  { key: "front_two", label: "Front two windows", short: "Front sides", group: "sides" },
  { key: "rear_sides", label: "Rear side windows", short: "Rear sides", group: "sides" },
  { key: "rear_windshield", label: "Rear windshield", short: "Back glass", group: "rear" },
  { key: "windshield", label: "Full windshield", short: "Windshield", group: "front" },
  { key: "sun_strip", label: "Windshield sun strip", short: "Sun strip", group: "front" },
  { key: "sunroof", label: "Sunroof", short: "Sunroof", group: "roof" },
  { key: "panoramic_roof", label: "Panoramic roof", short: "Pano roof", group: "roof" },
] as const;

export type CoverageKey = (typeof COVERAGE)[number]["key"];

export const COVERAGE_KEYS = COVERAGE.map((c) => c.key) as CoverageKey[];

export function coverageLabel(key: string) {
  return COVERAGE.find((c) => c.key === key)?.label ?? key;
}

export function isCoverageKey(key: string): key is CoverageKey {
  return (COVERAGE_KEYS as string[]).includes(key);
}

/** Pairs that cannot be combined on one vehicle. */
export const COVERAGE_CONFLICTS: Array<[CoverageKey, CoverageKey]> = [
  ["windshield", "sun_strip"],
  ["sunroof", "panoramic_roof"],
];

export const FILM_TECHNOLOGY_LABELS: Record<string, string> = {
  dyed: "Dyed",
  carbon: "Carbon",
  ceramic: "Ceramic",
  ir_ceramic: "IR Ceramic",
  solar: "Solar control",
  security: "Security / safety",
  decorative: "Decorative",
  privacy: "Privacy",
  anti_graffiti: "Anti-graffiti",
  ppf: "Paint protection film",
};

/**
 * General, technology-level descriptions (not product claims). Product-level
 * performance numbers are only displayed when a film record is spec-verified.
 */
export const FILM_TECHNOLOGY_NOTES: Record<string, string> = {
  dyed: "Entry-level film that darkens glass and reduces glare. Dye-based films can fade over time.",
  carbon: "Carbon particles give a deep matte finish without metal, so phone, GPS and radio signals are unaffected. Color-stable compared with dyed films.",
  ceramic: "Non-metallic ceramic particles target infrared heat while keeping clarity high. A common upgrade for daily comfort.",
  ir_ceramic: "A ceramic construction engineered for stronger infrared rejection. Chosen when cabin heat is the top priority.",
  solar: "Architectural film designed to reduce solar heat gain and glare through home and office glass.",
  security: "Thicker safety film that helps hold glass together when broken. Not a substitute for a security system.",
  decorative: "Frosted, patterned or gradient films for design and privacy.",
  privacy: "Reduces visibility into a space while admitting daylight.",
  anti_graffiti: "Sacrificial film that protects glass from scratching and etching and can be replaced.",
  ppf: "Clear urethane film that protects paint from chips and abrasion.",
};

export const VLT_COMMON = [5, 15, 20, 35, 50, 70];
