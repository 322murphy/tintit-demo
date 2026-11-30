import { requireStaff } from "@/lib/auth/session";
import { CmsTabs } from "@/components/cms/cms-tabs";

export default async function CmsLayout({ children }: { children: React.ReactNode }) {
  await requireStaff("cms.view");
  return (
    <>
      <div className="mb-1">
        <h1 className="text-xl font-semibold tracking-tight text-fg sm:text-2xl">Website CMS</h1>
        <p className="mt-1 text-sm text-muted">Pages, posts, media and everything visitors see. Drafts stay private until you publish.</p>
      </div>
      <div className="mt-4">
        <CmsTabs />
      </div>
      {children}
    </>
  );
}
