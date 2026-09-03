import { getDb } from "@/lib/db";
import { employees, profiles } from "@/lib/db/schema";
import { createEmployeeAction } from "@/lib/actions/employees";

export default async function EmployeesPage() {
  const db = await getDb();
  const staff = await db.select().from(employees);
  const people = await db.select().from(profiles);
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <div>
        <h1 className="text-2xl font-black">Employees</h1>
        <ul className="mt-4 space-y-2 text-sm">
          {staff.map((e) => {
            const p = people.find((x) => x.id === e.profileId);
            return (
              <li key={e.id} className="rounded border border-white/10 p-3">
                {p?.firstName} {p?.lastName} · {p?.role} · {p?.email}
              </li>
            );
          })}
        </ul>
      </div>
      <form action={createEmployeeAction} className="space-y-2 rounded-xl border border-white/10 p-4">
        <h2 className="font-bold">Add employee</h2>
        <input name="firstName" required placeholder="First name" className="h-9 w-full rounded bg-black px-2" />
        <input name="lastName" placeholder="Last name" className="h-9 w-full rounded bg-black px-2" />
        <input name="email" type="email" required placeholder="Email" className="h-9 w-full rounded bg-black px-2" />
        <input name="password" type="password" placeholder="Password (default TintIt!demo)" className="h-9 w-full rounded bg-black px-2" />
        <select name="role" className="h-9 w-full rounded bg-black">
          <option value="installer">Installer</option>
          <option value="sales">Sales</option>
          <option value="front_desk">Front desk</option>
          <option value="manager">Manager</option>
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="canInstall" /> Can install
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="canSell" /> Can sell
        </label>
        <button className="rounded bg-[#F5C400] px-3 py-2 font-bold text-black">Create</button>
      </form>
    </div>
  );
}
