import type { Metadata } from "next";
import Link from "next/link";
import { LoginForm } from "./login-form";
import { DEMO_PASSWORD, DEMO_USERS } from "@/lib/db/demo-accounts";
import { isDemoMode } from "@/components/demo-ribbon";

export const metadata: Metadata = { title: "Staff sign in", robots: { index: false } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const demo = isDemoMode();
  return (
    <div className="dark theme-site flex min-h-screen flex-col bg-bg text-fg lg:flex-row">
      <div className="relative hidden flex-1 overflow-hidden lg:block">
        <img src="/media/hero-car.jpg" alt="" className="absolute inset-0 h-full w-full object-cover opacity-60" />
        <div className="absolute inset-0 bg-gradient-to-r from-black/30 via-black/40 to-bg" />
        <div className="relative flex h-full flex-col justify-end p-12">
          <img src="/brand/tint-it-logo.png" alt="TINT it" className="mb-6 h-14 w-auto self-start" />
          <p className="font-display max-w-md text-4xl font-bold uppercase leading-none">The operating system behind every install.</p>
        </div>
      </div>
      <div className="flex flex-1 items-center justify-center p-6 lg:max-w-xl">
        <div className="w-full max-w-sm">
          <img src="/brand/tint-it-logo.png" alt="TINT it" className="mb-8 h-10 w-auto lg:hidden" />
          <h1 className="text-2xl font-semibold">Staff sign in</h1>
          <p className="mt-1 text-sm text-muted">Customers can sign in from the <Link href="/portal/login" className="underline">customer portal</Link>.</p>
          <LoginForm next={next} demoUsers={demo ? DEMO_USERS.map((u) => ({ email: u.email, name: u.name, role: u.title })) : []} demoPassword={demo ? DEMO_PASSWORD : null} />
        </div>
      </div>
    </div>
  );
}
