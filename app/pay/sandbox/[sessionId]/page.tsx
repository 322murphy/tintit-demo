 
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { FlaskConical, Lock } from "lucide-react";
import { getDb } from "@/lib/db";
import { checkoutSessions, invoices } from "@/lib/db/schema";
import { resolveToken } from "@/lib/auth/tokens";
import { paymentProvider } from "@/lib/integrations/payments";
import { shopContact } from "@/lib/services/portal";
import { formatCents } from "@/lib/money";
import { buttonClass } from "@/components/ui/button";
import { SandboxCheckout } from "@/components/documents/sandbox-checkout";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Demo checkout", robots: { index: false, follow: false } };

export default async function SandboxCheckoutPage({ params, searchParams }: { params: Promise<{ sessionId: string }>; searchParams: Promise<{ return?: string }> }) {
  if (paymentProvider() !== "sandbox") notFound();
  const { sessionId } = await params;
  const { return: returnRaw } = await searchParams;
  const db = await getDb();
  const [session] = await db.select().from(checkoutSessions).where(and(eq(checkoutSessions.provider, "sandbox"), eq(checkoutSessions.providerSessionId, sessionId))).limit(1);
  if (!session) notFound();
  const [inv] = await db.select().from(invoices).where(eq(invoices.id, session.invoiceId)).limit(1);
  const company = await shopContact(db, session.orgId);
  const tok = returnRaw ? await resolveToken(db, returnRaw, "invoice") : null;
  const returnToken = tok?.entityId === session.invoiceId ? returnRaw! : null;
  const invoiceHref = returnToken ? `/i/${encodeURIComponent(returnToken)}` : null;

  return (
    <div className="min-h-screen bg-[#e6e6e1] px-4 py-8 text-[#121214] sm:py-14">
      <div className="mx-auto max-w-md">
        <div className="mb-4 flex items-start gap-3 rounded-2xl border-2 border-dashed border-amber-500 bg-amber-50 px-4 py-3 text-amber-950" role="note">
          <FlaskConical className="mt-0.5 size-5 shrink-0" aria-hidden />
          <p className="text-sm">
            <strong className="block text-base">Demo sandbox — no real card is charged and no money moves.</strong>
            This screen stands in for Stripe Checkout. Completing it sends a signed test event through the same verified payment handler.
          </p>
        </div>
        <div className="overflow-hidden rounded-2xl bg-white shadow-[0_10px_40px_rgba(0,0,0,0.12)]">
          <div className="flex items-center justify-between bg-[#0a0a0b] px-5 py-4">
            <img src={company.logoUrl} alt={company.name} className="h-8 w-auto" />
            <span className="flex items-center gap-1 text-xs text-white/60">
              <Lock className="size-3" aria-hidden /> Test checkout
            </span>
          </div>
          <div className="p-6">
            <p className="text-sm text-black/55">{company.name}</p>
            <p className="mt-1 font-semibold">
              {inv?.kind === "deposit" ? "Deposit" : "Payment"} · Invoice {inv?.number}
            </p>
            <p className="tabular mt-4 font-display text-5xl font-bold">{formatCents(session.amountCents)}</p>
            <div className="mt-6">
              {session.status === "open" ? (
                <SandboxCheckout sessionId={session.providerSessionId} returnToken={returnToken} cancelHref={invoiceHref ? `${invoiceHref}?checkout=cancelled` : null} />
              ) : (
                <div className="space-y-3">
                  <p className="rounded-xl bg-green-50 px-4 py-3 text-sm text-green-900">This test checkout is {session.status === "complete" ? "complete — the payment was recorded through the verified handler" : session.status}.</p>
                  {invoiceHref ? (
                    <Link href={`${invoiceHref}?checkout=success`} className={buttonClass("primary", "lg", "w-full")}>
                      Back to invoice
                    </Link>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        </div>
        <p className="mt-4 text-center text-xs text-black/45">Session {session.providerSessionId}</p>
      </div>
    </div>
  );
}
