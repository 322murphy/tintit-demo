"use client";

import { useState } from "react";
import { Camera, ImagePlus } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/field";
import type { ActionState } from "@/lib/action";
import { cn } from "@/lib/utils";
import { PHOTO_STAGES } from "./styles";

type ServerAction = (prev: ActionState, form: FormData) => Promise<ActionState>;

/** Multi-photo upload with stage + visibility. Large mode is used on the installer tablet. */
export function PhotoUploadForm({
  action,
  hidden,
  stages = PHOTO_STAGES,
  defaultStage = "during",
  allowVisibility = true,
  capture = false,
  large = false,
}: {
  action: ServerAction;
  hidden: Record<string, string>;
  stages?: { value: string; label: string }[];
  defaultStage?: string;
  allowVisibility?: boolean;
  capture?: boolean;
  large?: boolean;
}) {
  const [count, setCount] = useState(0);
  return (
    <ActionForm action={action} resetOnSuccess onSuccess={() => setCount(0)} successMessage="Photos uploaded.">
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <div className={cn("grid gap-3", large ? "sm:grid-cols-2" : "sm:grid-cols-3")}>
        <label className={cn("flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border-strong bg-surface-2 text-center text-sm font-medium text-fg hover:border-brand", large ? "min-h-32 sm:col-span-2" : "min-h-24 sm:col-span-3")}>
          {capture ? <Camera className={large ? "size-8" : "size-6"} aria-hidden /> : <ImagePlus className={large ? "size-8" : "size-6"} aria-hidden />}
          <span>{count ? `${count} photo${count === 1 ? "" : "s"} selected` : capture ? "Take or choose photos" : "Choose photos (JPG, PNG, WEBP, HEIC · 10 MB each)"}</span>
          <input
            type="file"
            name="files"
            accept="image/*"
            multiple
            {...(capture ? { capture: "environment" as const } : {})}
            className="sr-only"
            onChange={(e) => setCount(e.currentTarget.files?.length ?? 0)}
          />
        </label>
        <div>
          <label htmlFor="photo-stage" className="mb-1 block text-sm font-medium">
            Stage
          </label>
          <select id="photo-stage" name="stage" defaultValue={defaultStage} className={cn(inputClass, large && "h-12 text-base")}>
            {stages.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        {allowVisibility ? (
          <div>
            <label htmlFor="photo-visibility" className="mb-1 block text-sm font-medium">
              Visibility
            </label>
            <select id="photo-visibility" name="visibility" defaultValue="internal" className={cn(inputClass, large && "h-12 text-base")}>
              <option value="internal">Internal only</option>
              <option value="customer">Visible to customer</option>
            </select>
          </div>
        ) : (
          <input type="hidden" name="visibility" value="internal" />
        )}
        <div className={cn("flex items-end", large && "sm:col-span-2")}>
          <SubmitButton size={large ? "xl" : "md"} pendingLabel="Uploading…" className={large ? "w-full" : undefined}>
            Upload
          </SubmitButton>
        </div>
      </div>
    </ActionForm>
  );
}
