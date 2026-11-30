"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { ArrowRight, Loader2, MessageSquare, Send, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { track } from "./track";

type Msg = { id: number; from: "bot" | "user"; text: string; links?: { label: string; href: string }[] };

const STARTERS = ["Ceramic vs. carbon?", "How much for my car?", "What are your hours?", "How dark can I go?"];

let seq = 0;

/** Floating website assistant. Answers come from published content; it never quotes prices or legal limits. */
export function Assistant({ companyName }: { companyName: string }) {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([
    { id: ++seq, from: "bot", text: `Hi! I can answer common questions about ${companyName} — films, services, hours and how quoting works. For an exact price, the instant quote is fastest.` },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [askContact, setAskContact] = useState(false);
  const [lastQuestion, setLastQuestion] = useState("");
  const [contactDone, setContactDone] = useState(false);
  const titleId = useId();
  const btn = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        btn.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [msgs, askContact]);

  async function send(text: string) {
    const message = text.trim().slice(0, 1000);
    if (!message || busy) return;
    setInput("");
    setMsgs((m) => [...m, { id: ++seq, from: "user", text: message }]);
    setBusy(true);
    try {
      const res = await fetch("/api/public/assistant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message }) });
      const data = (await res.json().catch(() => null)) as { reply?: string; links?: Msg["links"]; askContact?: boolean; error?: string } | null;
      if (!res.ok || !data?.reply) {
        setMsgs((m) => [...m, { id: ++seq, from: "bot", text: data?.error ?? "Sorry — I couldn't answer that right now. Please call or use the contact form." }]);
      } else {
        setMsgs((m) => [...m, { id: ++seq, from: "bot", text: data.reply!, links: data.links }]);
        if (data.askContact && !contactDone) {
          setLastQuestion(message);
          setAskContact(true);
        }
      }
    } catch {
      setMsgs((m) => [...m, { id: ++seq, from: "bot", text: "Connection problem — please try again." }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={open ? titleId : undefined}
        className={cn(
          "fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-4 z-40 inline-flex h-13 min-w-13 items-center justify-center gap-2 rounded-full border border-white/15 bg-surface/95 px-4 text-sm font-semibold text-fg shadow-[0_12px_40px_-12px_rgba(0,0,0,0.9)] backdrop-blur-xl transition-colors hover:border-white/40 md:bottom-6 md:right-6",
          open && "hidden",
        )}
      >
        <MessageSquare className="size-5 text-brand" strokeWidth={1.75} aria-hidden />
        <span className="hidden sm:inline">Ask a question</span>
        <span className="sr-only sm:hidden">Ask a question</span>
      </button>

      {open ? (
        <div
          role="dialog"
          aria-modal="false"
          aria-labelledby={titleId}
          className="fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] top-20 z-50 flex flex-col overflow-hidden rounded-sm border border-border bg-bg shadow-[0_30px_80px_-20px_rgba(0,0,0,0.95)] sm:inset-x-auto sm:right-6 sm:top-auto sm:h-[min(620px,calc(100dvh-8rem))] sm:w-[400px] md:bottom-6"
        >
          <div className="h-px bg-gradient-to-r from-brand via-brand/30 to-transparent" />
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div>
              <p id={titleId} className="font-display text-lg font-semibold uppercase tracking-[0.06em]">
                Ask {companyName}
              </p>
              <p className="text-[11px] uppercase tracking-[0.16em] text-faint">Automated · answers from published info</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                btn.current?.focus();
              }}
              className="inline-flex size-11 items-center justify-center rounded-sm text-muted hover:bg-surface-2 hover:text-fg"
            >
              <X className="size-5" strokeWidth={1.75} aria-hidden />
              <span className="sr-only">Close assistant</span>
            </button>
          </div>

          <div ref={listRef} className="scroll-thin flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite" aria-relevant="additions">
            {msgs.map((m) => (
              <div key={m.id} className={cn("flex", m.from === "user" ? "justify-end" : "justify-start")}>
                <div className={cn("max-w-[88%] rounded-sm px-3.5 py-2.5 text-sm leading-relaxed", m.from === "user" ? "bg-brand text-brand-ink" : "border border-border bg-surface text-fg/90")}>
                  <p className="whitespace-pre-line">{m.text}</p>
                  {m.links?.length ? (
                    <ul className="mt-2.5 flex flex-wrap gap-1.5">
                      {m.links.map((l) => (
                        <li key={l.href + l.label}>
                          <Link href={l.href} onClick={() => setOpen(false)} className="inline-flex min-h-9 items-center gap-1 rounded-sm border border-white/15 px-2.5 text-xs font-semibold text-fg hover:border-brand">
                            {l.label}
                            <ArrowRight className="size-3" aria-hidden />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </div>
            ))}
            {busy ? (
              <div className="flex items-center gap-2 text-xs text-muted">
                <Loader2 className="size-3.5 animate-spin" aria-hidden /> Looking that up…
              </div>
            ) : null}
            {msgs.length === 1 ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {STARTERS.map((s) => (
                  <button key={s} type="button" onClick={() => send(s)} className="min-h-9 rounded-sm border border-white/15 px-3 text-xs text-fg/85 hover:border-white/40">
                    {s}
                  </button>
                ))}
              </div>
            ) : null}
            {askContact && !contactDone ? (
              <ContactCapture
                question={lastQuestion}
                onDone={(reply) => {
                  setContactDone(true);
                  setAskContact(false);
                  setMsgs((m) => [...m, { id: ++seq, from: "bot", text: reply }]);
                  track("lead_submitted", { source: "assistant" });
                }}
                onDismiss={() => setAskContact(false)}
              />
            ) : null}
          </div>

          <form
            className="flex items-center gap-2 border-t border-border p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void send(input);
            }}
          >
            <label htmlFor={`${titleId}-input`} className="sr-only">
              Your question
            </label>
            <input
              ref={inputRef}
              id={`${titleId}-input`}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              maxLength={1000}
              autoComplete="off"
              placeholder="Type a question…"
              className="min-h-11 flex-1 rounded-sm border border-border-strong bg-surface px-3 text-sm text-fg placeholder:text-faint focus:border-ring focus:outline-none"
            />
            <button type="submit" disabled={busy || !input.trim()} className="inline-flex size-11 items-center justify-center rounded-sm bg-brand text-brand-ink disabled:opacity-40">
              <Send className="size-4" strokeWidth={2} aria-hidden />
              <span className="sr-only">Send</span>
            </button>
          </form>
        </div>
      ) : null}
    </>
  );
}

function ContactCapture({ question, onDone, onDismiss }: { question: string; onDone: (reply: string) => void; onDismiss: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const id = useId();

  async function submit(form: HTMLFormElement) {
    const fd = new FormData(form);
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const res = await fetch("/api/public/assistant/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: fd.get("name"), phone: fd.get("phone"), email: fd.get("email"), question: fd.get("question"), website: fd.get("website") }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; reply?: string; error?: string; fieldErrors?: Record<string, string> } | null;
      if (res.ok && data?.ok && data.reply) onDone(data.reply);
      else {
        setError(data?.error ?? "Please check the details and try again.");
        setFieldErrors(data?.fieldErrors ?? {});
      }
    } catch {
      setError("Connection problem — please try again.");
    } finally {
      setBusy(false);
    }
  }

  const input = "min-h-11 w-full rounded-sm border border-border-strong bg-bg px-3 text-sm text-fg placeholder:text-faint focus:border-ring focus:outline-none aria-[invalid=true]:border-danger";
  return (
    <form
      className="space-y-2 rounded-sm border border-brand/30 bg-surface p-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(e.currentTarget);
      }}
      noValidate
    >
      <p className="text-sm font-semibold text-fg">Want a team member to follow up?</p>
      <p className="text-xs text-muted">Leave your name and number and we&apos;ll get back to you about this question.</p>
      <input type="hidden" name="question" value={question} />
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Website
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <div>
        <label htmlFor={`${id}-name`} className="sr-only">
          Name
        </label>
        <input id={`${id}-name`} name="name" placeholder="Your name" autoComplete="name" required className={input} aria-invalid={fieldErrors.name ? true : undefined} />
        {fieldErrors.name ? <p className="mt-1 text-xs text-danger">{fieldErrors.name}</p> : null}
      </div>
      <div>
        <label htmlFor={`${id}-phone`} className="sr-only">
          Mobile phone
        </label>
        <input id={`${id}-phone`} name="phone" type="tel" placeholder="Mobile phone" autoComplete="tel" required className={input} aria-invalid={fieldErrors.phone ? true : undefined} />
        {fieldErrors.phone ? <p className="mt-1 text-xs text-danger">{fieldErrors.phone}</p> : null}
      </div>
      <div>
        <label htmlFor={`${id}-email`} className="sr-only">
          Email (optional)
        </label>
        <input id={`${id}-email`} name="email" type="email" placeholder="Email (optional)" autoComplete="email" className={input} aria-invalid={fieldErrors.email ? true : undefined} />
        {fieldErrors.email ? <p className="mt-1 text-xs text-danger">{fieldErrors.email}</p> : null}
      </div>
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2 pt-1">
        <button type="submit" disabled={busy} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-sm bg-brand px-3 text-sm font-semibold text-brand-ink disabled:opacity-60">
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
          Send to the team
        </button>
        <button type="button" onClick={onDismiss} className="min-h-11 rounded-sm border border-white/15 px-3 text-sm text-muted hover:text-fg">
          No thanks
        </button>
      </div>
      <p className="text-[11px] leading-relaxed text-faint">Used only to answer your question. No marketing messages unless you opt in later.</p>
    </form>
  );
}
