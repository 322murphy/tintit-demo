import { ServiceView } from "@/components/site/service-page";
import type { Metadata } from "next";
export const metadata: Metadata = { title: "Automotive Window Tint" };
export default function Page() {
  return <ServiceView slug="automotive" />;
}
