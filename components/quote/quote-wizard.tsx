"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/forms";
import { publicQuoteStep } from "@/lib/actions/quotes";
import { formatMoney } from "@/lib/utils";

type Option = { value: string; label: string };
type Totals = { lines: { label: string; totalCents: number }[]; totalCents: number; computed: boolean; quoteId?: string };

const CLASSES: Option[] = [
  { value: "coupe", label: "Coupe" },
  { value: "sedan", label: "Sedan" },
  { value: "truck", label: "Truck" },
  { value: "suv", label: "SUV" },
  { value: "large-suv", label: "Large SUV" },
  { value: "van", label: "Van" },
  { value: "specialty", label: "Specialty" },
];

export function QuoteWizard({
  packages,
  resume,
}: {
  packages: { slug: string; name: string }[];
  resume?: {
    quoteId: string;
    year?: number | null;
    make?: string | null;
    model?: string | null;
    vehicleType?: string | null;
  };
}) {
  const router = useRouter();
  const [years, setYears] = useState<Option[]>([]);
  const [makes, setMakes] = useState<Option[]>([]);
  const [models, setModels] = useState<Option[]>([]);
  const [year, setYear] = useState(String(resume?.year ?? ""));
  const [make, setMake] = useState(resume?.make ?? "");
  const [model, setModel] = useState(resume?.model ?? "");
  const [vehicleType, setVehicleType] = useState(resume?.vehicleType ?? "truck");
  const [coverage, setCoverage] = useState("full_vehicle");
  const [packageSlug, setPackageSlug] = useState(packages[0]?.slug ?? "premium-ceramic");
  const [windshield, setWindshield] = useState(false);
  const [windshieldStrip, setWindshieldStrip] = useState(false);
  const [sunroof, setSunroof] = useState(false);
  const [panoramicRoof, setPanoramicRoof] = useState(false);
  const [tintRemoval, setTintRemoval] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [quoteId, setQuoteId] = useState(resume?.quoteId ?? "");
  const [totals, setTotals] = useState<Totals | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    fetch("/api/vehicles")
      .then((r) => r.json())
      .then((d) => setYears(d.years ?? []));
  }, []);

  useEffect(() => {
    if (!year) return;
    fetch(`/api/vehicles?year=${year}`)
      .then((r) => r.json())
      .then((d) => setMakes(d.makes ?? []))
      .catch(() => setMakes([]));
  }, [year]);

  useEffect(() => {
    if (!year || !make) return;
    fetch(`/api/vehicles?year=${year}&make=${encodeURIComponent(make)}`)
      .then((r) => r.json())
      .then((d) => setModels(d.models ?? []))
      .catch(() => setModels([]));
  }, [year, make]);

  const canPrice = year && make && model && vehicleType && packageSlug;

  async function price(alsoContact = false) {
    if (!canPrice) return;
    setPending(true);
    setError(null);
    const fd = new FormData();
    if (quoteId) fd.set("quoteId", quoteId);
    fd.set("year", year);
    fd.set("make", make);
    fd.set("model", model);
    fd.set("vehicleType", vehicleType);
    fd.set("coverage", coverage);
    fd.set("packageSlug", packageSlug);
    if (windshield) fd.set("windshield", "true");
    if (windshieldStrip) fd.set("windshieldStrip", "true");
    if (sunroof) fd.set("sunroof", "true");
    if (panoramicRoof) fd.set("panoramicRoof", "true");
    if (tintRemoval) fd.set("tintRemoval", "true");
    if (alsoContact) {
      fd.set("firstName", firstName);
      fd.set("lastName", lastName);
      fd.set("phone", phone);
      fd.set("email", email);
    }
    try {
      const result = await publicQuoteStep(fd);
      setQuoteId(result.quoteId);
      setTotals({ ...result.totals, computed: result.computed, quoteId: result.quoteId });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not price this vehicle");
    } finally {
      setPending(false);
    }
  }

  const packageName = useMemo(
    () => packages.find((p) => p.slug === packageSlug)?.name ?? packageSlug,
    [packages, packageSlug],
  );

  return (
    <div className="grid gap-8 md:grid-cols-2">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!phone && !email) {
            setError("Enter a phone or email so we can save your quote.");
            return;
          }
          await price(true);
        }}
      >
        <div className="grid grid-cols-3 gap-3">
          <div>
            <Label>Year</Label>
            <select
              className="mt-1 h-10 w-full rounded-md border border-white/15 bg-black/40 px-2"
              value={year}
              onChange={(e) => setYear(e.target.value)}
            >
              <option value="">Year</option>
              {years.map((y) => (
                <option key={y.value} value={y.value}>
                  {y.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label>Make</Label>
            <select
              className="mt-1 h-10 w-full rounded-md border border-white/15 bg-black/40 px-2"
              value={make}
              onChange={(e) => setMake(e.target.value)}
            >
              <option value="">Make</option>
              {makes.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label>Model</Label>
            <select
              className="mt-1 h-10 w-full rounded-md border border-white/15 bg-black/40 px-2"
              value={model}
              onChange={(e) => setModel(e.target.value)}
            >
              <option value="">Model</option>
              {models.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <Label>Vehicle type</Label>
          <select
            className="mt-1 h-10 w-full rounded-md border border-white/15 bg-black/40 px-2"
            value={vehicleType}
            onChange={(e) => setVehicleType(e.target.value)}
          >
            {CLASSES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label>Coverage</Label>
          <select
            className="mt-1 h-10 w-full rounded-md border border-white/15 bg-black/40 px-2"
            value={coverage}
            onChange={(e) => setCoverage(e.target.value)}
          >
            <option value="full_vehicle">Full vehicle</option>
            <option value="rear_half">Rear half</option>
            <option value="front_two">Front two</option>
          </select>
        </div>
        <div>
          <Label>Film package</Label>
          <select
            className="mt-1 h-10 w-full rounded-md border border-white/15 bg-black/40 px-2"
            value={packageSlug}
            onChange={(e) => setPackageSlug(e.target.value)}
          >
            {packages.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2 text-sm">
          {[
            ["Windshield", windshield, setWindshield],
            ["Windshield strip", windshieldStrip, setWindshieldStrip],
            ["Sunroof", sunroof, setSunroof],
            ["Panoramic roof", panoramicRoof, setPanoramicRoof],
            ["Tint removal", tintRemoval, setTintRemoval],
          ].map(([label, value, setter]) => (
            <label key={String(label)} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={Boolean(value)}
                onChange={(e) => (setter as (v: boolean) => void)(e.target.checked)}
              />
              {label as string}
            </label>
          ))}
        </div>
        <Button type="button" variant="secondary" disabled={!canPrice || pending} onClick={() => price(false)}>
          {pending ? "Pricing…" : "Calculate price"}
        </Button>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>First name</Label>
            <Input value={firstName} onChange={(e) => setFirstName(e.target.value)} required />
          </div>
          <div>
            <Label>Last name</Label>
            <Input value={lastName} onChange={(e) => setLastName(e.target.value)} />
          </div>
          <div>
            <Label>Phone</Label>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div>
            <Label>Email</Label>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
        </div>
        {error ? <p className="text-sm text-red-400">{error}</p> : null}
        <Button type="submit" disabled={pending}>
          Save quote & create my lead
        </Button>
      </form>
      <aside className="rounded-xl border border-white/10 bg-[#121212] p-6">
        <p className="text-sm text-white/50">Quote</p>
        <h2 className="text-2xl font-black">
          {year} {make} {model}
        </h2>
        <p className="text-white/70">{packageName}</p>
        <ul className="mt-4 space-y-2 text-sm">
          {totals?.lines.map((line) => (
            <li key={line.label} className="flex justify-between">
              <span>{line.label}</span>
              <span>{formatMoney(line.totalCents)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-3xl font-black text-[#F5C400]">{totals ? formatMoney(totals.totalCents) : "—"}</p>
        <Button
          className="mt-6 w-full"
          disabled={!quoteId || !totals?.computed}
          onClick={() => router.push(`/booking?quoteId=${quoteId}`)}
        >
          Book this package
        </Button>
      </aside>
    </div>
  );
}
