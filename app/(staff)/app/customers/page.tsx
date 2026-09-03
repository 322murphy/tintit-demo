import { getDb } from "@/lib/db";
import { customers } from "@/lib/db/schema";
import { desc } from "drizzle-orm";
import Link from "next/link";
import { createCustomerAction } from "@/lib/actions/customers";
import { redirect } from "next/navigation";

async function create(formData: FormData) {
  "use server";
  const customer = await createCustomerAction(formData);
  redirect(`/app/customers/${customer.id}`);
}

export default async function CustomersPage() {
  const rows = await (await getDb()).select().from(customers).orderBy(desc(customers.updatedAt));
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_280px]">
      <div>
        <h1 className="text-2xl font-black">Customers</h1>
        <ul className="mt-4 divide-y divide-white/10">
          {rows.map((c) => (
            <li key={c.id} className="py-3">
              <Link href={`/app/customers/${c.id}`} className="font-semibold hover:text-[#F5C400]">
                {c.firstName} {c.lastName}
              </Link>
              <p className="text-sm text-white/50">
                {c.phone} {c.email}
              </p>
            </li>
          ))}
        </ul>
      </div>
      <form action={create} className="space-y-2 rounded-xl border border-white/10 p-4">
        <h2 className="font-bold">Walk-in / manual</h2>
        <input name="firstName" required placeholder="First name" className="h-9 w-full rounded border border-white/15 bg-black px-2 text-sm" />
        <input name="lastName" placeholder="Last name" className="h-9 w-full rounded border border-white/15 bg-black px-2 text-sm" />
        <input name="phone" placeholder="Phone" className="h-9 w-full rounded border border-white/15 bg-black px-2 text-sm" />
        <input name="email" placeholder="Email" className="h-9 w-full rounded border border-white/15 bg-black px-2 text-sm" />
        <input type="hidden" name="source" value="walk-in" />
        <button className="rounded-md bg-[#F5C400] px-3 py-2 text-sm font-bold text-black">Create customer</button>
      </form>
    </div>
  );
}
