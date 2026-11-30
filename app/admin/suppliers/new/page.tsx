import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { SupplierForm } from "../supplier-form";

export const metadata: Metadata = { title: "New supplier" };

export default async function NewSupplierPage() {
  await requireStaff("purchasing.create");
  return (
    <>
      <PageHeader title="New supplier" breadcrumbs={[{ label: "Suppliers", href: "/admin/suppliers" }, { label: "New" }]} />
      <Card className="max-w-3xl">
        <CardBody>
          <SupplierForm />
        </CardBody>
      </Card>
    </>
  );
}
