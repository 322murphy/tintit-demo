import Image from "next/image";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return (
    <div className="flex min-h-screen items-center justify-center bg-black px-4">
      <form action="/api/auth/login" method="post" className="w-full max-w-sm space-y-4 rounded-xl border border-white/10 p-6">
        <Image src="/brand/tint-it-logo.png" alt="TINT it" width={160} height={48} className="mx-auto h-12 w-auto" />
        <h1 className="text-center text-xl font-bold">Staff login</h1>
        {error ? <p className="text-center text-sm text-red-400">{decodeURIComponent(error)}</p> : null}
        <input name="email" type="email" required placeholder="Email" className="h-10 w-full rounded-md border border-white/15 bg-black/40 px-3" />
        <input name="password" type="password" required placeholder="Password" className="h-10 w-full rounded-md border border-white/15 bg-black/40 px-3" />
        <button className="w-full rounded-md bg-[#F5C400] py-2 font-bold text-black">Sign in</button>
        <p className="text-center text-xs text-white/40">Seeded owner: owner@tintit.local / TintIt!demo</p>
      </form>
    </div>
  );
}
