"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import { ActionForm, SubmitButton, fieldError } from "@/components/ui/action-form";
import { Checkbox, Textarea } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { resolveFeedbackAction, saveFeedbackResponseAction } from "./actions";
import { suggestResponse } from "./suggest";

export function ResponseForm({ id, draft, canPublish, rating, firstName, companyName, companyPhone, disabled }: { id: string; draft: string | null; canPublish: boolean; rating: number; firstName: string | null; companyName: string; companyPhone: string; disabled?: boolean }) {
  const [text, setText] = useState(draft ?? "");
  return (
    <ActionForm action={saveFeedbackResponseAction} successMessage="Saved.">
      {(state) => (
        <fieldset disabled={disabled} className="space-y-3">
          <input type="hidden" name="id" value={id} />
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">Response draft</span>
            <Button size="xs" variant="ghost" onClick={() => setText(suggestResponse({ rating, firstName, companyName, companyPhone }))}>
              <Sparkles className="size-3.5" aria-hidden /> Suggest draft
            </Button>
          </div>
          <Textarea name="responseDraft" aria-label="Response draft" rows={7} value={text} onChange={(e) => setText(e.target.value)} error={fieldError(state, "responseDraft")} hint="A starting point only — personalize it. Nothing here is sent or posted automatically." />
          <Checkbox name="canPublish" label="Customer gave permission to publish this feedback" hint="Record only explicit permission (e.g. they ticked the box or said yes in writing)" defaultChecked={canPublish} />
          <SubmitButton size="sm" variant="outline">
            Save
          </SubmitButton>
        </fieldset>
      )}
    </ActionForm>
  );
}

export function ResolveForm({ id }: { id: string }) {
  return (
    <ActionForm action={resolveFeedbackAction}>
      {(state) => (
        <div className="space-y-3">
          <input type="hidden" name="id" value={id} />
          <Textarea label="How was it resolved?" name="resolutionNote" rows={3} required error={fieldError(state, "resolutionNote")} placeholder="e.g. Re-applied driver window film under warranty on 12/3; customer confirmed satisfied." />
          <SubmitButton size="sm" variant="success">
            Mark resolved
          </SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}
