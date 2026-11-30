import { ShieldAlert } from "lucide-react";
import { EmptyState } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";

export const metadata = { title: "Access denied" };

export default function ForbiddenPage() {
  return (
    <EmptyState
      icon={ShieldAlert}
      title="You don’t have access to that area"
      description="Your role doesn’t include permission for this page. Ask an owner or administrator if you need access."
      action={<LinkButton href="/admin">Back to dashboard</LinkButton>}
      className="mt-10"
    />
  );
}
