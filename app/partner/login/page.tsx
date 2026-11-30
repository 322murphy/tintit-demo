import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Truck } from "lucide-react";
import { getCtx } from "@/lib/auth/session";
import { DEMO_PARTNER_EMAIL, DEMO_PASSWORD } from "@/lib/db/demo-accounts";
import { PartnerLoginForm } from "@/components/portal/partner-login-form";

export const metadata: Metadata = { title: "Partner sign-in", robots: { index: false, follow: false } };

export default async function PartnerLoginPage() {
  const ctx = await getCtx();
  if (ctx?.kind === "partner") redirect("/partner");
  const demo = process.env.DEMO_MODE === "true";
  return (
    <div className="mx-auto grid max-w-4xl gap-8 py-4 md:grid-cols-2 md:py-10">
      <div>
        <Truck className="size-9 text-[#c9a400]" aria-hidden />
        <p className="mt-3 text-xs font-bold uppercase tracking-[0.2em] text-muted">Dealer & fleet partners</p>
        <h1 className="mt-2 font-display text-4xl font-bold uppercase leading-none">Partner sign-in</h1>
        <p className="mt-3 text-muted">Submit install requests at your account pricing, track every unit and download statements.</p>
        <p className="mt-6 text-sm text-muted">
          Not a partner yet? <Link href="/contact" className="font-semibold text-fg underline">Ask about fleet pricing</Link>.
        </p>
      </div>
      <div className="rounded-2xl border border-border bg-surface p-6 shadow-sm">
        <PartnerLoginForm />
        {demo ? (
          <p className="mt-5 rounded-lg bg-surface-2 p-3 text-xs text-muted">
            Demo account: <code className="font-semibold text-fg">{DEMO_PARTNER_EMAIL}</code> / <code className="font-semibold text-fg">{DEMO_PASSWORD}</code>
          </p>
        ) : null}
      </div>
    </div>
  );
}
