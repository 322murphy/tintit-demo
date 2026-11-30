import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { getPublicOrg } from "@/lib/services/core";
import { defaultSettings, getSettings } from "@/lib/settings";
import { NOT_FOUND_LINKS, NotFoundView } from "@/components/site/not-found-view";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

async function company() {
  try {
    const db = await getDb();
    const org = await getPublicOrg(db);
    return (await getSettings(db, org.id)).company;
  } catch {
    return defaultSettings().company;
  }
}

export default async function NotFound() {
  const c = await company();
  return (
    <div className="dark theme-site flex min-h-screen flex-col bg-bg text-fg">
      <header className="border-b border-border">
        <div className="mx-auto flex h-[72px] w-full max-w-7xl items-center px-5 sm:px-8">
          <Link href="/" aria-label={`${c.name} home`} className="rounded-sm p-1">
            <img src={c.logoUrl} alt={c.name} width={1024} height={336} className="h-9 w-auto mix-blend-lighten [filter:contrast(1.15)]" />
          </Link>
        </div>
      </header>
      <main className="flex-1">
        <NotFoundView links={NOT_FOUND_LINKS} />
      </main>
    </div>
  );
}
