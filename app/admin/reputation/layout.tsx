import { requireStaff } from "@/lib/auth/session";
import { Alert } from "@/components/ui/primitives";
import { ReputationTabs } from "./tabs";

export default async function ReputationLayout({ children }: { children: React.ReactNode }) {
  await requireStaff("reputation.view");
  return (
    <>
      <div className="mb-4">
        <h1 className="text-xl font-semibold tracking-tight text-fg sm:text-2xl">Reputation</h1>
        <p className="mt-1 text-sm text-muted">Private feedback, complaint handling and review invitations.</p>
      </div>
      <Alert tone="brand" className="mb-4" title="Fair review policy">
        Every eligible customer receives the same review invitation regardless of their feedback rating (no review gating). No fake reviews or review scraping.
      </Alert>
      <ReputationTabs />
      {children}
    </>
  );
}
