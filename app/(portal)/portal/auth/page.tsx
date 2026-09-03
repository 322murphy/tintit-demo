import { completePortalAuth } from "@/lib/actions/portal";
import { redirect } from "next/navigation";

export default async function PortalAuth({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  if (!token) redirect("/portal/login");
  const result = await completePortalAuth(token);
  if (!result.ok) {
    return <div className="px-4 py-20 text-center">{result.error}</div>;
  }
  redirect("/portal");
}
