import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarCheck, FileText, Receipt, ShieldCheck } from "lucide-react";
import { getCtx } from "@/lib/auth/session";
import { PortalLoginForm } from "@/components/portal/login-form";

export const metadata: Metadata = { title: "Customer portal sign-in", robots: { index: false, follow: false } };

export default async function PortalLoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const ctx = await getCtx();
  if (ctx?.kind === "customer") redirect("/portal");
  const { error } = await searchParams;
  return (
    <div className="mx-auto grid max-w-4xl gap-8 py-4 md:grid-cols-2 md:py-10">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-muted">Customer portal</p>
        <h1 className="mt-2 font-display text-4xl font-bold uppercase leading-none">Sign in</h1>
        <p className="mt-3 text-muted">No password needed — we&apos;ll email you a secure, one-time link.</p>
        <ul className="mt-6 space-y-3 text-sm">
          {[
            { icon: CalendarCheck, text: "See and reschedule appointments" },
            { icon: FileText, text: "Approve estimates" },
            { icon: Receipt, text: "Pay invoices and download receipts" },
            { icon: ShieldCheck, text: "View warranties and file a claim" },
          ].map((i) => (
            <li key={i.text} className="flex items-center gap-3">
              <span className="grid size-8 place-items-center rounded-full bg-[#121214] text-[#f5c400]">
                <i.icon className="size-4" aria-hidden />
              </span>
              {i.text}
            </li>
          ))}
        </ul>
      </div>
      <div className="rounded-2xl border border-border bg-surface p-6 shadow-sm">
        <PortalLoginForm expired={error === "expired"} />
        <p className="mt-6 text-center text-xs text-muted">
          Dealer or fleet partner?{" "}
          <Link href="/partner/login" className="font-semibold text-fg underline">
            Partner sign-in
          </Link>
        </p>
      </div>
    </div>
  );
}
