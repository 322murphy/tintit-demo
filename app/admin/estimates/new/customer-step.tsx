"use client";

import { useRouter } from "next/navigation";
import { CustomerPicker } from "@/components/crm/customer-picker";

export function CustomerStep({ carry }: { carry: Record<string, string> }) {
  const router = useRouter();
  return (
    <div className="max-w-xl">
      <CustomerPicker
        label="Who is this estimate for?"
        onSelect={(c) => {
          if (!c) return;
          const sp = new URLSearchParams({ ...carry, customerId: c.id });
          router.push(`/admin/estimates/new?${sp.toString()}`);
        }}
        hint="Search by name, email, phone or company. New customer? Create them first from Customers → New."
      />
    </div>
  );
}
