"use client";

import { useState, useTransition } from "react";
import { Loader2, Search } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Input, Select, Textarea } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { CustomerPicker } from "@/components/ops/customer-picker";
import { customerAssetsAction, type CustomerAssets } from "@/components/ops/actions";
import { APPOINTMENT_KINDS } from "@/lib/catalog/labels";
import { formatInTz, zonedParts } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { createAppointmentAction, findSlotsAction } from "../actions";

type Loc = { id: string; name: string; timezone: string; slotIntervalMin: number; bays: { id: string; name: string }[]; techs: { id: string; name: string }[] };
type Slot = { startsAt: string; bayId: string | null; bayName: string | null; technicianId: string | null; technicianName: string | null };

export function AppointmentForm({
  locations,
  initial,
}: {
  locations: Loc[];
  initial: { customer: { id: string; label: string } | null; assets: CustomerAssets | null; locationId: string; date: string; kind: string; jobId: string | null; vehicleId: string | null; propertyId: string | null; durationMin: number };
}) {
  const [assets, setAssets] = useState<CustomerAssets | null>(initial.assets);
  const [locationId, setLocationId] = useState(initial.locationId);
  const [kind, setKind] = useState(initial.kind);
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState("09:00");
  const [duration, setDuration] = useState(String(initial.durationMin));
  const [bayId, setBayId] = useState("");
  const [technicianId, setTechnicianId] = useState("");
  const [jobId, setJobId] = useState(initial.jobId ?? "");
  const [vehicleId, setVehicleId] = useState(initial.vehicleId ?? "");
  const [propertyId, setPropertyId] = useState(initial.propertyId ?? "");
  const [mobile, setMobile] = useState(initial.kind === "mobile_install");
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [slotMsg, setSlotMsg] = useState<string | null>(null);
  const [loadingAssets, startAssets] = useTransition();
  const [searching, startSearch] = useTransition();

  const loc = locations.find((l) => l.id === locationId) ?? locations[0];
  const needsBay = !mobile && !["site_inspection", "consultation"].includes(kind);

  const pickCustomer = (c: { id: string } | null) => {
    setJobId("");
    setVehicleId("");
    setPropertyId("");
    setAssets(null);
    if (!c) return;
    startAssets(async () => setAssets(await customerAssetsAction(c.id)));
  };

  const pickJob = (id: string) => {
    setJobId(id);
    const j = assets?.openJobs.find((x) => x.id === id);
    if (!j) return;
    if (j.vehicleId) setVehicleId(j.vehicleId);
    if (j.propertyId) setPropertyId(j.propertyId);
    if (locations.some((l) => l.id === j.locationId)) setLocationId(j.locationId);
    setDuration(String(j.durationMin));
  };

  const findSlots = () =>
    startSearch(async () => {
      setSlotMsg(null);
      const res = await findSlotsAction({ locationId, date, durationMin: Number(duration) || 60, needsBay });
      if (!res.ok) {
        setSlots(null);
        setSlotMsg(res.error);
        return;
      }
      setSlots(res.slots);
      setSlotMsg(res.closures.length ? `Closed: ${res.closures.join("; ")}` : res.slots.length ? null : "No open slots for that date and duration. Try another day or a shorter duration, or enter a time manually.");
    });

  const slotTime = (s: Slot) => {
    const p = zonedParts(new Date(s.startsAt), loc.timezone);
    return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
  };
  const applySlot = (s: Slot) => {
    setTime(slotTime(s));
    setBayId(needsBay ? (s.bayId ?? "") : "");
    setTechnicianId(s.technicianId ?? "");
  };

  return (
    <ActionForm action={createAppointmentAction} redirectTo={(s) => (s.data?.redirect ? String(s.data.redirect) : undefined)}>
      {(state) => (
        <div className="space-y-6">
          <section className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <CustomerPicker initial={initial.customer} onChange={pickCustomer} required error={fieldError(state, "customerId")} />
              {loadingAssets ? (
                <p className="mt-1 flex items-center gap-1 text-xs text-muted">
                  <Loader2 className="size-3 animate-spin" aria-hidden /> Loading vehicles, properties and open jobs…
                </p>
              ) : null}
            </div>
            <Select label="Appointment type" name="kind" value={kind} onChange={(e) => { setKind(e.target.value); if (e.target.value === "mobile_install") setMobile(true); }} options={APPOINTMENT_KINDS} error={fieldError(state, "kind")} />
            <Select
              label="Link to open job"
              name="jobId"
              value={jobId}
              onChange={(e) => pickJob(e.target.value)}
              placeholder={assets?.openJobs.length ? "No job (stand-alone visit)" : "No open jobs for this customer"}
              options={(assets?.openJobs ?? []).map((j) => ({ value: j.id, label: j.label }))}
              error={fieldError(state, "jobId")}
              hint="Linking schedules the job and assigns the technician."
            />
            <Select label="Vehicle" name="vehicleId" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} placeholder="—" options={(assets?.vehicles ?? []).map((v) => ({ value: v.id, label: v.label }))} error={fieldError(state, "vehicleId")} />
            <Select label="Property" name="propertyId" value={propertyId} onChange={(e) => setPropertyId(e.target.value)} placeholder="—" options={(assets?.properties ?? []).map((p) => ({ value: p.id, label: p.label }))} error={fieldError(state, "propertyId")} />
          </section>

          <section className="grid gap-4 sm:grid-cols-4">
            <Select
              wrapperClassName="sm:col-span-2"
              label="Location"
              name="locationId"
              value={locationId}
              onChange={(e) => {
                setLocationId(e.target.value);
                setBayId("");
                setTechnicianId("");
                setSlots(null);
              }}
              options={locations.map((l) => ({ value: l.id, label: l.name }))}
              error={fieldError(state, "locationId")}
            />
            <Input label="Date" name="date" type="date" value={date} onChange={(e) => { setDate(e.target.value); setSlots(null); }} required error={fieldError(state, "date")} />
            <Input label="Start time" name="time" type="time" step={(loc.slotIntervalMin || 15) * 60} value={time} onChange={(e) => setTime(e.target.value)} required error={fieldError(state, "time")} hint={loc.timezone.replace("_", " ")} />
            <Input label="Duration (min)" name="durationMin" type="number" min={15} max={720} step={15} value={duration} onChange={(e) => setDuration(e.target.value)} required error={fieldError(state, "durationMin")} />
            <Select label="Bay" name="bayId" value={bayId} onChange={(e) => setBayId(e.target.value)} disabled={!needsBay} placeholder={needsBay ? "Auto-assign" : "Not needed"} options={loc.bays.map((b) => ({ value: b.id, label: b.name }))} error={fieldError(state, "bayId")} />
            <Select wrapperClassName="sm:col-span-2" label="Technician" name="technicianId" value={technicianId} onChange={(e) => setTechnicianId(e.target.value)} placeholder="Auto-assign" options={loc.techs.map((t) => ({ value: t.id, label: t.name }))} error={fieldError(state, "technicianId")} />
          </section>

          <section className="rounded-xl border border-border bg-surface-2 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">Find open slots</h3>
                <p className="text-xs text-muted">Checks shop hours, closures, buffers, bays, technician schedules and time off for {loc.name}.</p>
              </div>
              <Button variant="outline" size="sm" onClick={findSlots} disabled={searching}>
                {searching ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Search className="size-4" aria-hidden />} Find slots
              </Button>
            </div>
            {slotMsg ? <p className="mt-3 text-sm text-warning">{slotMsg}</p> : null}
            {slots && slots.length ? (
              <div className="mt-3 flex flex-wrap gap-2" role="list" aria-label="Open slots">
                {slots.map((s) => {
                  const active = slotTime(s) === time && (s.technicianId ?? "") === technicianId;
                  return (
                    <button
                      key={`${s.startsAt}-${s.technicianId}-${s.bayId}`}
                      type="button"
                      role="listitem"
                      aria-pressed={active}
                      onClick={() => applySlot(s)}
                      className={cn("rounded-lg border px-3 py-1.5 text-left text-xs hover:border-brand", active ? "border-brand bg-brand/15" : "border-border-strong bg-surface")}
                    >
                      <span className="block text-sm font-semibold">{formatInTz(s.startsAt, loc.timezone, "time")}</span>
                      <span className="text-muted">{[s.bayName, s.technicianName].filter(Boolean).join(" · ")}</span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </section>

          <section className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="flex items-start gap-2.5 text-sm">
                <input type="checkbox" name="isMobile" checked={mobile} onChange={(e) => setMobile(e.target.checked)} className="mt-0.5 size-4 accent-[var(--brand)]" />
                <span>
                  <span className="font-medium">Mobile install / on-site visit</span>
                  <span className="block text-xs text-muted">No bay is reserved; the technician travels to the address.</span>
                </span>
              </label>
            </div>
            {mobile ? <Input wrapperClassName="sm:col-span-2" label="Service address" name="address" required error={fieldError(state, "address")} placeholder="Street, city" /> : null}
            <Input wrapperClassName="sm:col-span-2" label="Title" name="title" placeholder="Auto: vehicle or property — appointment type" error={fieldError(state, "title")} />
            <Textarea wrapperClassName="sm:col-span-2" label="Notes" name="notes" rows={3} placeholder="Visible to staff on the calendar" />
          </section>
          <div className="flex gap-2">
            <SubmitButton pendingLabel="Booking…">Book appointment</SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}
