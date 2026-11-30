/**
 * NHTSA vPIC (public, no key). Used for make/model lookup and VIN decode.
 * The quote flow always offers manual entry when this service is unavailable.
 */

const BASE = "https://vpic.nhtsa.dot.gov/api/vehicles";
const cache = new Map<string, { at: number; data: unknown }>();
const TTL = 1000 * 60 * 60 * 24;

async function getJson<T>(url: string): Promise<T | null> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL) return hit.data as T;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000), next: { revalidate: 86400 } });
    if (!res.ok) return null;
    const data = (await res.json()) as T;
    cache.set(url, { at: Date.now(), data });
    return data;
  } catch {
    return null;
  }
}

export const POPULAR_MAKES = [
  "Acura", "Audi", "BMW", "Buick", "Cadillac", "Chevrolet", "Chrysler", "Dodge", "Ford", "GMC", "Genesis", "Honda", "Hyundai", "Infiniti",
  "Jeep", "Kia", "Land Rover", "Lexus", "Lincoln", "Mazda", "Mercedes-Benz", "Mini", "Mitsubishi", "Nissan", "Porsche", "Ram", "Rivian",
  "Subaru", "Tesla", "Toyota", "Volkswagen", "Volvo",
];

export async function modelsFor(make: string, year?: number) {
  const url = year
    ? `${BASE}/GetModelsForMakeYear/make/${encodeURIComponent(make)}/modelyear/${year}?format=json`
    : `${BASE}/GetModelsForMake/${encodeURIComponent(make)}?format=json`;
  const data = await getJson<{ Results: { Model_Name: string }[] }>(url);
  if (!data) return null;
  return Array.from(new Set(data.Results.map((r) => r.Model_Name.trim()))).sort();
}

export async function decodeVin(vin: string) {
  if (!/^[A-HJ-NPR-Z0-9]{17}$/i.test(vin)) return null;
  const data = await getJson<{ Results: Record<string, string>[] }>(`${BASE}/DecodeVinValues/${vin}?format=json`);
  const r = data?.Results?.[0];
  if (!r || !r.Make) return null;
  return {
    year: Number(r.ModelYear) || null,
    make: r.Make,
    model: r.Model,
    trim: r.Trim || null,
    bodyClass: r.BodyClass || null,
    doors: Number(r.Doors) || null,
  };
}

/** Maps an NHTSA body class to one of the default vehicle class keys. */
export function bodyClassToVehicleClass(bodyClass: string | null | undefined): string | null {
  if (!bodyClass) return null;
  const b = bodyClass.toLowerCase();
  if (b.includes("coupe") || b.includes("convertible")) return "coupe";
  if (b.includes("hatchback")) return "hatchback";
  if (b.includes("sedan")) return "sedan";
  if (b.includes("pickup")) return "truck";
  if (b.includes("van")) return "van";
  if (b.includes("sport utility") || b.includes("suv") || b.includes("crossover") || b.includes("wagon")) return "suv";
  return null;
}
