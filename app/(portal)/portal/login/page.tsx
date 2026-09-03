import { requestPortalLink } from "@/lib/actions/portal";

export default async function PortalLogin({
  searchParams,
}: {
  searchParams: Promise<{ sent?: string }>;
}) {
  const { sent } = await searchParams;
  async function send(formData: FormData) {
    "use server";
    await requestPortalLink(String(formData.get("email")));
  }
  return (
    <div className="mx-auto max-w-sm px-4 py-20">
      <h1 className="text-2xl font-black">Customer portal</h1>
      <p className="mt-2 text-sm text-white/60">We&apos;ll email a magic link. If email isn&apos;t configured, the link is logged as not_configured.</p>
      {sent ? <p className="mt-4 text-emerald-300">If we have that email, a link is on the way.</p> : null}
      <form action={send} className="mt-6 space-y-3">
        <input name="email" type="email" required className="h-10 w-full rounded border border-white/15 bg-black px-3" placeholder="Email" />
        <button className="w-full rounded bg-[#F5C400] py-2 font-bold text-black">Send magic link</button>
      </form>
    </div>
  );
}
