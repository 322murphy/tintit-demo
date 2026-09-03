import Link from "next/link";
import { logoutAction } from "@/lib/actions/auth";
import type { SessionUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";

const LINKS = [
  { href: "/app", label: "Dashboard", permission: "dashboard.view" as const },
  { href: "/app/pipeline", label: "Pipeline", permission: "pipeline.view" as const },
  { href: "/app/customers", label: "Customers", permission: "customers.read" as const },
  { href: "/app/quotes", label: "Quotes", permission: "quotes.read" as const },
  { href: "/app/schedule", label: "Schedule", permission: "schedule.read" as const },
  { href: "/app/jobs", label: "Jobs", permission: "jobs.read" as const },
  { href: "/app/inbox", label: "Inbox", permission: "inbox.write" as const },
  { href: "/app/invoices", label: "Invoices", permission: "payments.write" as const },
  { href: "/app/inventory", label: "Inventory", permission: "inventory.read" as const },
  { href: "/app/tasks", label: "Tasks", permission: "dashboard.view" as const },
  { href: "/app/reports", label: "Reports", permission: "reports.view" as const },
  { href: "/app/employees", label: "Employees", permission: "employees.write" as const },
  { href: "/app/settings", label: "Settings", permission: "settings.write" as const },
  { href: "/installer", label: "Installer", permission: "installer.mobile" as const },
];

export function StaffShell({ user, children }: { user: SessionUser; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white md:grid md:grid-cols-[220px_1fr]">
      <aside className="hidden border-r border-white/10 p-4 md:block">
        <p className="text-lg font-black text-[#F5C400]">TINT it</p>
        <p className="text-xs text-white/40">
          {user.firstName} · {user.role}
        </p>
        <nav className="mt-6 flex flex-col gap-1 text-sm">
          {LINKS.filter((l) => can(user.role, l.permission)).map((l) => (
            <Link key={l.href} href={l.href} className="rounded-md px-2 py-1.5 hover:bg-white/10">
              {l.label}
            </Link>
          ))}
        </nav>
        <form action={logoutAction} className="mt-8">
          <button className="text-sm text-white/50">Sign out</button>
        </form>
      </aside>
      <div>
        <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <form action="/app/search" className="w-full max-w-md">
            <input name="q" placeholder="Search customer, phone, VIN, quote, job…" className="h-9 w-full rounded-md border border-white/10 bg-black/40 px-3 text-sm" />
          </form>
          <Link href="/app/assistant" className="ml-3 text-sm text-[#F5C400]">
            AI
          </Link>
        </header>
        <nav className="flex gap-3 overflow-x-auto border-b border-white/10 px-3 py-2 text-xs md:hidden">
          {LINKS.filter((l) => can(user.role, l.permission)).map((l) => (
            <Link key={l.href} href={l.href} className="whitespace-nowrap text-white/80">
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="p-4 md:p-6">{children}</div>
      </div>
    </div>
  );
}
