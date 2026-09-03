export type VehicleOption = { value: string; label: string };

const NHTSA = "https://vpic.nhtsa.dot.gov/api/vehicles";

async function nhtsa<T>(path: string): Promise<T> {
  const res = await fetch(`${NHTSA}${path}${path.includes("?") ? "&" : "?"}format=json`, {
    next: { revalidate: 60 * 60 * 24 },
  });
  if (!res.ok) throw new Error("NHTSA vehicle lookup failed");
  return res.json() as Promise<T>;
}

export async function fetchMakesForYear(year: number): Promise<VehicleOption[]> {
  const data = await nhtsa<{ Results: { MakeName: string; MakeId: number }[] }>(
    `/GetMakesForVehicleType/car?year=${year}`,
  );
  const extra = await nhtsa<{ Results: { MakeName: string }[] }>(
    `/GetMakesForVehicleType/truck`,
  ).catch(() => ({ Results: [] as { MakeName: string }[] }));
  const names = new Set<string>();
  for (const r of [...data.Results, ...extra.Results]) {
    if (r.MakeName) names.add(r.MakeName);
  }
  return [...names].sort().map((name) => ({ value: name, label: name }));
}

export async function fetchModels(year: number, make: string): Promise<VehicleOption[]> {
  const data = await nhtsa<{ Results: { Model_Name: string }[] }>(
    `/GetModelsForMakeYear/make/${encodeURIComponent(make)}/modelyear/${year}`,
  );
  return data.Results.filter((r) => r.Model_Name).map((r) => ({
    value: r.Model_Name,
    label: r.Model_Name,
  }));
}

export function yearOptions(from = 1990) {
  const now = new Date().getFullYear() + 1;
  const years: VehicleOption[] = [];
  for (let y = now; y >= from; y--) years.push({ value: String(y), label: String(y) });
  return years;
}
