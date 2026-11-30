"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ArrowRight, Bot, Check, Copy, Loader2, SendHorizontal, Sparkles, User } from "lucide-react";
import type { AssistantAnswer, Fact } from "@/lib/services/ai-assistant";
import { cn } from "@/lib/utils";
import { askAssistant } from "./actions";

type Msg = { id: number; role: "user" | "assistant"; text: string; answer?: AssistantAnswer; error?: boolean };

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1800);
      }}
      className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs font-medium hover:bg-surface-2"
    >
      {done ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
      {done ? "Copied" : "Copy"}
    </button>
  );
}

function FactView({ fact }: { fact: Fact }) {
  if (fact.kind === "table") {
    return (
      <div className="overflow-hidden rounded-lg border border-border">
        <p className="border-b border-border bg-surface-2 px-3 py-1.5 text-xs font-semibold text-muted">{fact.title}</p>
        {fact.rows.length ? (
          <div className="max-h-80 overflow-auto scroll-thin">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-surface text-faint">
                <tr>
                  {fact.columns.map((c) => (
                    <th key={c} className="px-3 py-1.5 font-medium">
                      {c}
                    </th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {fact.rows.map((r, i) => (
                  <tr key={i} className="align-top">
                    {r.cells.map((cell, j) => (
                      <td key={j} className={cn("px-3 py-1.5", j === 0 && "font-medium text-fg")}>
                        {cell}
                      </td>
                    ))}
                    <td className="px-2 py-1.5 text-right">
                      {r.href ? (
                        <Link href={r.href} className="text-muted hover:text-fg" aria-label="Open">
                          <ArrowRight className="size-3.5" />
                        </Link>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-3 py-3 text-xs text-muted">No matching records.</p>
        )}
      </div>
    );
  }
  if (fact.kind === "stats") {
    return (
      <div className="rounded-lg border border-border p-3">
        {fact.title ? <p className="mb-2 text-xs font-semibold text-muted">{fact.title}</p> : null}
        <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
          {fact.items.map((i) => (
            <div key={i.label}>
              <dt className="text-[11px] uppercase tracking-wide text-faint">{i.label}</dt>
              <dd className="tabular text-sm font-medium text-fg">{i.value}</dd>
              {i.hint ? <dd className="text-xs text-muted">{i.hint}</dd> : null}
            </div>
          ))}
        </dl>
      </div>
    );
  }
  if (fact.kind === "draft") {
    return (
      <div className="rounded-lg border border-brand/40 bg-brand/5 p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-muted">{fact.title} · not sent</p>
          <CopyButton text={fact.text} />
        </div>
        <pre className="whitespace-pre-wrap font-sans text-sm text-fg">{fact.text}</pre>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link href={fact.href} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand px-3 text-sm font-semibold text-brand-ink hover:brightness-95">
        {fact.label} <ArrowRight className="size-3.5" aria-hidden />
      </Link>
      {fact.note ? <span className="text-xs text-muted">{fact.note}</span> : null}
    </div>
  );
}

export function AssistantChat({ suggestions, llmLabel }: { suggestions: string[]; llmLabel: string }) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [pending, start] = useTransition();
  const nextId = useRef(1);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, pending]);

  const ask = (text: string) => {
    const q = text.trim();
    if (!q || pending) return;
    if (/<[^>]+>/.test(q)) {
      setInput(q);
      inputRef.current?.focus();
      return;
    }
    setMessages((m) => [...m, { id: nextId.current++, role: "user", text: q }]);
    setInput("");
    start(async () => {
      const res = await askAssistant(q);
      setMessages((m) => [...m, res.ok ? { id: nextId.current++, role: "assistant", text: res.answer.text, answer: res.answer } : { id: nextId.current++, role: "assistant", text: res.error, error: true }]);
    });
  };

  return (
    <div className="flex min-h-[560px] flex-col rounded-xl border border-border bg-surface">
      <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-5" aria-live="polite">
        {!messages.length ? (
          <div className="py-6 text-center">
            <span className="mx-auto flex size-11 items-center justify-center rounded-full bg-brand/15">
              <Sparkles className="size-5 text-fg" aria-hidden />
            </span>
            <p className="mt-3 font-semibold text-fg">Ask about your shop</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted">Answers come from live records and respect your permissions. I can draft and propose, but I never send, book or change anything.</p>
          </div>
        ) : null}
        {messages.map((m) => (
          <div key={m.id} className={cn("flex gap-3", m.role === "user" && "flex-row-reverse")}>
            <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-full", m.role === "user" ? "bg-surface-3" : "bg-brand text-brand-ink")}>{m.role === "user" ? <User className="size-4" aria-hidden /> : <Bot className="size-4" aria-hidden />}</span>
            <div className={cn("min-w-0 max-w-[92%] space-y-3", m.role === "user" && "text-right")}>
              <div className={cn("inline-block rounded-2xl px-3.5 py-2 text-left text-sm", m.role === "user" ? "bg-surface-3 text-fg" : m.error ? "bg-danger-bg text-danger" : m.answer?.denied ? "bg-warning-bg text-warning" : "bg-surface-2 text-fg")}>
                <p className="whitespace-pre-wrap">{m.text}</p>
              </div>
              {m.answer?.facts.map((f, i) => (
                <FactView key={i} fact={f} />
              ))}
              {m.answer && !m.answer.denied ? (
                <p className="text-[11px] text-faint">
                  {m.answer.provider === "rules" ? "Deterministic answer from your data" : `Phrased by ${m.answer.provider} from the facts above (${m.answer.inputTokens + m.answer.outputTokens} tokens)`}
                  {m.answer.tools.length ? ` · ${m.answer.tools.join(", ")}` : ""}
                </p>
              ) : null}
            </div>
          </div>
        ))}
        {pending ? (
          <div className="flex items-center gap-2 text-sm text-muted">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Looking that up…
          </div>
        ) : null}
        <div ref={endRef} />
      </div>
      <div className="border-t border-border p-3 sm:p-4">
        <div className="mb-3 flex flex-wrap gap-1.5">
          {suggestions.map((s) => (
            <button key={s} type="button" disabled={pending} onClick={() => ask(s)} className="rounded-full border border-border bg-surface px-3 py-1 text-xs font-medium text-muted hover:border-brand/50 hover:text-fg disabled:opacity-50">
              {s}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
          className="flex items-end gap-2"
        >
          <label htmlFor="ai-input" className="sr-only">
            Ask the assistant
          </label>
          <textarea
            id="ai-input"
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                ask(input);
              }
            }}
            rows={1}
            maxLength={500}
            placeholder="e.g. Which estimates need follow-up?"
            className="max-h-32 min-h-10 flex-1 resize-none rounded-lg border border-border-strong bg-surface px-3 py-2 text-sm text-fg placeholder:text-faint focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/30"
          />
          <button type="submit" disabled={pending || !input.trim()} className="inline-flex size-10 items-center justify-center rounded-lg bg-brand text-brand-ink hover:brightness-95 disabled:opacity-50" aria-label="Send">
            <SendHorizontal className="size-4" />
          </button>
        </form>
        <p className="mt-2 text-[11px] text-faint">{llmLabel} · 30 questions per 10 minutes · every exchange is logged.</p>
      </div>
    </div>
  );
}
