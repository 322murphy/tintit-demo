"use client";

import { useState } from "react";
import { askBusinessAssistant } from "@/lib/ai/assistant";

export default function AssistantPage() {
  const [q, setQ] = useState("Who hasn't been contacted today?");
  const [answer, setAnswer] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-2xl font-black">AI operations assistant</h1>
      <p className="text-sm text-white/50">Read-only over live CRM data. It will not take payments or change jobs silently.</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setPending(true);
          const result = await askBusinessAssistant(q);
          setAnswer("error" in result && result.error ? result.error : result.answer ?? "");
          setPending(false);
        }}
      >
        <textarea value={q} onChange={(e) => setQ(e.target.value)} className="min-h-24 w-full rounded border border-white/15 bg-black p-3" />
        <button disabled={pending} className="mt-2 rounded bg-[#F5C400] px-4 py-2 font-bold text-black">
          {pending ? "Thinking…" : "Ask"}
        </button>
      </form>
      {answer ? <pre className="whitespace-pre-wrap rounded-xl border border-white/10 p-4 text-sm">{answer}</pre> : null}
    </div>
  );
}
