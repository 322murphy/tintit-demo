"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Eraser, PenLine, Type } from "lucide-react";
import { inputClass } from "@/components/ui/field";
import { cn } from "@/lib/utils";

/**
 * Customer authorization signature: draw with finger/stylus/mouse or type a
 * name. Either way the form receives `signatureData` (PNG data URL) and
 * `signatureName` (printed name).
 */
export function SignatureField({
  nameField = "signatureName",
  dataField = "signatureData",
  defaultName = "",
  error,
  large,
}: {
  nameField?: string;
  dataField?: string;
  defaultName?: string;
  error?: string;
  large?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [mode, setMode] = useState<"draw" | "type">("draw");
  const [name, setName] = useState(defaultName);
  const [data, setData] = useState("");
  const [hasInk, setHasInk] = useState(false);

  const setup = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ratio = window.devicePixelRatio || 1;
    const rect = c.getBoundingClientRect();
    c.width = Math.max(1, Math.round(rect.width * ratio));
    c.height = Math.max(1, Math.round(rect.height * ratio));
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#111";
    setHasInk(false);
    setData("");
  }, []);

  useEffect(() => {
    if (mode !== "draw") return;
    setup();
    const onResize = () => setup();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [mode, setup]);

  useEffect(() => {
    if (mode !== "type") return;
    if (!name.trim()) return setData("");
    const c = document.createElement("canvas");
    c.width = 900;
    c.height = 220;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = "#111";
    ctx.font = "italic 84px 'Brush Script MT', 'Segoe Script', 'Snell Roundhand', cursive";
    ctx.textBaseline = "middle";
    ctx.fillText(name.trim(), 30, 115, 840);
    setData(c.toDataURL("image/png"));
  }, [mode, name]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = e.currentTarget.getContext("2d");
    if (!ctx) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    const p = point(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + 0.1, p.y + 0.1);
    ctx.stroke();
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const ctx = e.currentTarget.getContext("2d");
    if (!ctx) return;
    const p = point(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };
  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    drawing.current = false;
    setHasInk(true);
    setData(e.currentTarget.toDataURL("image/png"));
  };

  return (
    <div className="space-y-3">
      <div>
        <label htmlFor={nameField} className="mb-1 block text-sm font-medium text-fg">
          Printed name<span className="ml-0.5 text-danger" aria-hidden="true">*</span>
        </label>
        <input id={nameField} name={nameField} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" className={cn(inputClass, large && "h-12 text-base")} aria-invalid={error ? true : undefined} />
      </div>
      <div>
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="text-sm font-medium text-fg">Signature</span>
          <div className="flex gap-1" role="group" aria-label="Signature method">
            <button type="button" onClick={() => setMode("draw")} aria-pressed={mode === "draw"} className={cn("inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium", mode === "draw" ? "bg-surface-3 text-fg" : "text-muted hover:text-fg")}>
              <PenLine className="size-3.5" aria-hidden /> Draw
            </button>
            <button type="button" onClick={() => setMode("type")} aria-pressed={mode === "type"} className={cn("inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium", mode === "type" ? "bg-surface-3 text-fg" : "text-muted hover:text-fg")}>
              <Type className="size-3.5" aria-hidden /> Type
            </button>
          </div>
        </div>
        {mode === "draw" ? (
          <div className="relative">
            <canvas
              ref={canvasRef}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
              aria-label="Signature pad. Sign with your finger, stylus or mouse."
              role="img"
              className={cn("block w-full touch-none rounded-lg border border-border-strong bg-white", large ? "h-48" : "h-36", error && "border-danger")}
            />
            {!hasInk ? <span className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-xs text-neutral-400">Sign here</span> : null}
            <button type="button" onClick={setup} className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-white/90 px-2 py-1 text-xs font-medium text-neutral-700 shadow-sm ring-1 ring-neutral-200 hover:bg-white">
              <Eraser className="size-3.5" aria-hidden /> Clear
            </button>
          </div>
        ) : (
          <div className={cn("flex items-center rounded-lg border border-border-strong bg-white px-4", large ? "h-48" : "h-36")}>
            {data ? <img src={data} alt={`Typed signature: ${name}`} className="h-full max-h-28 w-auto" /> : <span className="text-sm text-neutral-400">Type the printed name above to generate a typed signature.</span>}
          </div>
        )}
        <input type="hidden" name={dataField} value={data} />
        {error ? (
          <p className="mt-1 text-xs font-medium text-danger" role="alert">
            {error}
          </p>
        ) : (
          <p className="mt-1 text-xs text-muted">By signing, the customer authorizes the work and confirms the film and shade listed above.</p>
        )}
      </div>
    </div>
  );
}
