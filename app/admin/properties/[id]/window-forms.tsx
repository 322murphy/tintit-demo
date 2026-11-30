"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/field";
import { Alert } from "@/components/ui/primitives";
import { ConfirmSubmitButton } from "@/components/crm/confirm-submit";
import { GLASS_TYPES } from "@/lib/catalog/labels";
import { REVIEW_GLASS_TYPES } from "@/lib/pricing/architectural";
import { deleteWindow, saveWindow } from "../actions";

export type WindowRow = {
  id: string;
  building: string | null;
  floor: string | null;
  room: string;
  label: string | null;
  widthIn: number;
  heightIn: number;
  quantity: number;
  glassType: string;
  orientation: string | null;
  existingFilm: boolean;
  condition: string | null;
  accessRequirement: "none" | "ladder" | "lift" | "scaffold";
  notes: string | null;
};

const ORIENTATIONS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

function WindowFields({ propertyId, w, onDone }: { propertyId: string; w?: WindowRow; onDone: () => void }) {
  const [width, setWidth] = useState(w ? String(w.widthIn) : "");
  const [height, setHeight] = useState(w ? String(w.heightIn) : "");
  const [qty, setQty] = useState(w ? String(w.quantity) : "1");
  const [glass, setGlass] = useState(w?.glassType ?? "single_clear");
  const sqftEach = (Number(width) * Number(height)) / 144;
  const sqft = sqftEach * Math.max(0, Number(qty) || 0);
  return (
    <ActionForm action={saveWindow} onSuccess={onDone}>
      {(state) => (
        <div className="grid gap-3 sm:grid-cols-4">
          {w ? <input type="hidden" name="id" value={w.id} /> : null}
          <input type="hidden" name="propertyId" value={propertyId} />
          <Input label="Building" name="building" defaultValue={w?.building ?? ""} placeholder="Main" />
          <Input label="Floor" name="floor" defaultValue={w?.floor ?? ""} placeholder="1" />
          <Input label="Room" name="room" required defaultValue={w?.room ?? ""} wrapperClassName="sm:col-span-2" error={fieldError(state, "room")} placeholder="Living room" />
          <Input label="Label" name="label" defaultValue={w?.label ?? ""} wrapperClassName="sm:col-span-2" placeholder="West picture window" />
          <Select label="Orientation" name="orientation" defaultValue={w?.orientation ?? ""} placeholder="—" options={ORIENTATIONS.map((o) => ({ value: o, label: o }))} />
          <Select
            label="Access"
            name="accessRequirement"
            defaultValue={w?.accessRequirement ?? "none"}
            options={[
              { value: "none", label: "Floor level" },
              { value: "ladder", label: "Ladder" },
              { value: "lift", label: "Lift" },
              { value: "scaffold", label: "Scaffold" },
            ]}
          />
          <Input label="Width (in)" name="widthIn" inputMode="decimal" required value={width} onChange={(e) => setWidth(e.target.value)} error={fieldError(state, "widthIn")} />
          <Input label="Height (in)" name="heightIn" inputMode="decimal" required value={height} onChange={(e) => setHeight(e.target.value)} error={fieldError(state, "heightIn")} />
          <Input label="Quantity" name="quantity" type="number" min={1} required value={qty} onChange={(e) => setQty(e.target.value)} error={fieldError(state, "quantity")} />
          <div className="flex flex-col justify-end pb-2 text-sm">
            <span className="text-xs text-muted">Area</span>
            <span className="tabular font-semibold">{Number.isFinite(sqft) && sqft > 0 ? `${sqft.toFixed(1)} sq ft` : "—"}</span>
            {Number(qty) > 1 && sqftEach > 0 ? <span className="text-xs text-faint">{sqftEach.toFixed(1)} each</span> : null}
          </div>
          <Select label="Glass type" name="glassType" value={glass} onChange={(e) => setGlass(e.target.value)} options={GLASS_TYPES} wrapperClassName="sm:col-span-2" />
          <Input label="Condition" name="condition" defaultValue={w?.condition ?? ""} wrapperClassName="sm:col-span-2" placeholder="Good, seal failure, scratches…" />
          {REVIEW_GLASS_TYPES[glass] ? (
            <Alert tone="warning" className="sm:col-span-4">
              {REVIEW_GLASS_TYPES[glass]}
            </Alert>
          ) : null}
          {sqftEach > 100 ? (
            <Alert tone="warning" className="sm:col-span-4">
              Panes over 100 sq ft need a thermal-stress review.
            </Alert>
          ) : null}
          <Checkbox name="existingFilm" label="Existing film must be removed" defaultChecked={w?.existingFilm} className="sm:col-span-4" />
          <Textarea label="Notes" name="notes" defaultValue={w?.notes ?? ""} wrapperClassName="sm:col-span-4" rows={2} />
          <div className="sm:col-span-4">
            <SubmitButton pendingLabel="Saving…">{w ? "Save window" : "Add window"}</SubmitButton>
          </div>
        </div>
      )}
    </ActionForm>
  );
}

export function AddWindowDialog({ propertyId }: { propertyId: string }) {
  return (
    <Dialog
      size="lg"
      title="Add window measurement"
      description="Measure the visible glass (daylight opening) in inches."
      triggerVariant="primary"
      trigger={
        <>
          <Plus className="size-4" aria-hidden /> Add window
        </>
      }
    >
      {(close) => <WindowFields propertyId={propertyId} onDone={close} />}
    </Dialog>
  );
}

export function EditWindowDialog({ propertyId, w }: { propertyId: string; w: WindowRow }) {
  return (
    <Dialog
      size="lg"
      title={`Edit ${w.room}${w.label ? ` — ${w.label}` : ""}`}
      triggerVariant="ghost"
      triggerSize="xs"
      trigger={
        <>
          <Pencil className="size-3.5" aria-hidden />
          <span className="sr-only">Edit {w.room}</span>
        </>
      }
    >
      {(close) => <WindowFields propertyId={propertyId} w={w} onDone={close} />}
    </Dialog>
  );
}

export function DeleteWindowButton({ propertyId, id, label }: { propertyId: string; id: string; label: string }) {
  return (
    <ActionForm action={deleteWindow} showStatus={false}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="propertyId" value={propertyId} />
      <ConfirmSubmitButton variant="ghost" size="xs" message={`Delete the measurement for ${label}?`} className="text-danger">
        <Trash2 className="size-3.5" aria-hidden />
        <span className="sr-only">Delete {label}</span>
      </ConfirmSubmitButton>
    </ActionForm>
  );
}
