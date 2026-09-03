import type { Metadata } from "next";
import { capturePublicLead } from "@/lib/actions/public-lead";
import { getCompanySettings } from "@/lib/settings";
import { isDbConfigured } from "@/lib/db";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Contact" };

async function contactAction(formData: FormData) {
  "use server";
  if (!isDbConfigured()) throw new Error("Database not configured");
  await capturePublicLead({
    firstName: String(formData.get("firstName") || "Unknown"),
    lastName: String(formData.get("lastName") || ""),
    phone: String(formData.get("phone") || ""),
    email: String(formData.get("email") || ""),
    source: "contact-form",
    landingPage: "/contact",
  });
  redirect("/contact?sent=1");
}

export default async function ContactPage({
  searchParams,
}: {
  searchParams: Promise<{ sent?: string }>;
}) {
  const { sent } = await searchParams;
  const company = isDbConfigured() ? await getCompanySettings().catch(() => null) : null;
  return (
    <div className="mx-auto max-w-xl px-4 py-16">
      <h1 className="text-4xl font-black">Contact</h1>
      <p className="mt-2 text-white/60">Call, text, or send a message. Every form becomes a CRM lead.</p>
      {company?.phone ? (
        <div className="mt-4 flex gap-4">
          <a className="font-bold text-[#F5C400]" href={`tel:${company.phone}`}>
            Call now
          </a>
          <a className="font-bold text-[#F5C400]" href={`sms:${company.phone}`}>
            Text us
          </a>
        </div>
      ) : (
        <p className="mt-3 text-sm text-white/50">Add a shop phone in Settings → Company to enable Call / Text CTAs.</p>
      )}
      {sent ? <p className="mt-6 text-emerald-300">Message received. We&apos;ll follow up.</p> : null}
      <form action={contactAction} className="mt-8 space-y-3">
        <input name="firstName" required placeholder="First name" className="h-10 w-full rounded-md border border-white/15 bg-black/40 px-3" />
        <input name="lastName" placeholder="Last name" className="h-10 w-full rounded-md border border-white/15 bg-black/40 px-3" />
        <input name="phone" placeholder="Phone" className="h-10 w-full rounded-md border border-white/15 bg-black/40 px-3" />
        <input name="email" type="email" placeholder="Email" className="h-10 w-full rounded-md border border-white/15 bg-black/40 px-3" />
        <button className="rounded-md bg-[#F5C400] px-4 py-2 font-bold text-black">Send</button>
      </form>
    </div>
  );
}
