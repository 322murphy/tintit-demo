"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Eraser } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Optional drawn signature. Pointer events cover mouse, pen and touch; the
 * PNG data URL is written to a hidden input so it posts with the form.
 * Keyboard users sign by typing their name (always required alongside).
 */
export function SignaturePad({ name = "signature", className, onChange }: { name?: string; className?: string; onChange?: (dataUrl: string) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [value, setValue] = useState("");

  const resize = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ratio = Math.max(1, window.devicePixelRatio || 1);
    const { width, height } = c.getBoundingClientRect();
    c.width = Math.round(width * ratio);
    c.height = Math.round(height * ratio);
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = "#111";
  }, []);

  useEffect(() => {
    resize();
  }, [resize]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const commit = () => {
    const c = canvasRef.current;
    if (!c) return;
    const url = c.toDataURL("image/png");
    setValue(url);
    onChange?.(url);
  };

  const clear = () => {
    const c = canvasRef.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.restore();
    setValue("");
    onChange?.("");
  };

  return (
    <div className={className}>
      <div className="relative">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={value ? "Your drawn signature" : "Signature area. Draw with your finger, pen or mouse."}
          className={cn("h-36 w-full touch-none rounded-xl border-2 border-dashed bg-white", value ? "border-black/30" : "border-black/20")}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drawing.current = true;
            last.current = point(e);
            const ctx = e.currentTarget.getContext("2d");
            if (ctx && last.current) {
              ctx.beginPath();
              ctx.arc(last.current.x, last.current.y, 1, 0, Math.PI * 2);
              ctx.fillStyle = "#111";
              ctx.fill();
            }
          }}
          onPointerMove={(e) => {
            if (!drawing.current || !last.current) return;
            const ctx = e.currentTarget.getContext("2d");
            const p = point(e);
            if (!ctx) return;
            ctx.beginPath();
            ctx.moveTo(last.current.x, last.current.y);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
            last.current = p;
          }}
          onPointerUp={() => {
            if (!drawing.current) return;
            drawing.current = false;
            last.current = null;
            commit();
          }}
          onPointerCancel={() => {
            drawing.current = false;
            last.current = null;
          }}
        />
        {!value ? <span className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-xs text-black/35">Sign here (optional)</span> : null}
        <span className="pointer-events-none absolute inset-x-6 bottom-8 border-b border-black/15" aria-hidden />
      </div>
      <div className="mt-2 flex justify-end">
        <button type="button" onClick={clear} disabled={!value} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-black/60 hover:bg-black/5 hover:text-black disabled:opacity-40">
          <Eraser className="size-3.5" aria-hidden /> Clear signature
        </button>
      </div>
      <input type="hidden" name={name} value={value} />
    </div>
  );
}
