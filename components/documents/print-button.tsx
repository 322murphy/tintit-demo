"use client";

import { Printer } from "lucide-react";
import { buttonClass, type ButtonVariant } from "@/components/ui/button";

export function PrintButton({ label = "Print / save PDF", variant = "outline" }: { label?: string; variant?: ButtonVariant }) {
  return (
    <button type="button" onClick={() => window.print()} className={buttonClass(variant, "sm")}>
      <Printer className="size-4" aria-hidden /> {label}
    </button>
  );
}
