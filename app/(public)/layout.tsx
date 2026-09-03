import { SiteFooter, SiteHeader } from "@/components/site/chrome";

export const dynamic = "force-dynamic";

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#0a0a0a]">
      <SiteHeader />
      <main>{children}</main>
      <SiteFooter />
    </div>
  );
}
