"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { buttonClass, type ButtonSize, type ButtonVariant } from "./button";
import { cn } from "@/lib/utils";

/**
 * Accessible modal built on the native <dialog> element (focus trap, Esc to
 * close, inert background). Children may be a render function receiving close().
 */
export function Dialog({
  trigger,
  title,
  description,
  children,
  triggerVariant = "outline",
  triggerSize = "sm",
  triggerClassName,
  size = "md",
  open: controlledOpen,
  onOpenChange,
}: {
  trigger?: React.ReactNode;
  title: string;
  description?: string;
  children: React.ReactNode | ((close: () => void) => React.ReactNode);
  triggerVariant?: ButtonVariant;
  triggerSize?: ButtonSize;
  triggerClassName?: string;
  size?: "sm" | "md" | "lg" | "xl";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (v: boolean) => {
    if (controlledOpen === undefined) setInternalOpen(v);
    onOpenChange?.(v);
  };

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const close = () => setOpen(false);
  const width = { sm: "max-w-md", md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-4xl" }[size];

  return (
    <>
      {trigger ? (
        <button type="button" className={buttonClass(triggerVariant, triggerSize, triggerClassName)} onClick={() => setOpen(true)}>
          {trigger}
        </button>
      ) : null}
      <dialog
        ref={ref}
        onClose={close}
        onClick={(e) => {
          if (e.target === ref.current) close();
        }}
        aria-labelledby="dialog-title"
        className={cn("m-auto w-[calc(100%-2rem)] rounded-2xl border border-border bg-surface p-0 text-fg shadow-2xl", width)}
      >
        {open ? (
          <div className="max-h-[85vh] overflow-y-auto p-5 sm:p-6">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <h2 id="dialog-title" className="text-lg font-semibold">
                  {title}
                </h2>
                {description ? <p className="mt-1 text-sm text-muted">{description}</p> : null}
              </div>
              <button type="button" onClick={close} className="rounded-md p-1 text-muted hover:bg-surface-2 hover:text-fg" aria-label="Close dialog">
                <X className="size-5" />
              </button>
            </div>
            {typeof children === "function" ? children(close) : children}
          </div>
        ) : null}
      </dialog>
    </>
  );
}

/** A form-submit button that asks for confirmation first. */
export function ConfirmSubmit({ children, message, variant = "danger", size = "sm", className }: { children: React.ReactNode; message: string; variant?: ButtonVariant; size?: ButtonSize; className?: string }) {
  return (
    <button
      type="submit"
      className={buttonClass(variant, size, className)}
      onClick={(e) => {
        if (!window.confirm(message)) e.preventDefault();
      }}
    >
      {children}
    </button>
  );
}
