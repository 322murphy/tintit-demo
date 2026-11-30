import type { Permission } from "@/lib/auth/permissions";

export type NavItem = { href: string; label: string; icon: string; perm: Permission | Permission[]; group: string };

/** Staff navigation. Visibility mirrors permissions; pages still enforce access server-side. */
export const NAV: NavItem[] = [
  { href: "/admin", label: "Dashboard", icon: "LayoutDashboard", perm: "dashboard.view", group: "Overview" },
  { href: "/admin/inbox", label: "Inbox", icon: "MessagesSquare", perm: "inbox.view", group: "Overview" },
  { href: "/admin/calendar", label: "Calendar", icon: "CalendarDays", perm: "calendar.view", group: "Overview" },
  { href: "/admin/tasks", label: "Tasks", icon: "ListChecks", perm: "tasks.view", group: "Overview" },
  { href: "/admin/leads", label: "Leads", icon: "Magnet", perm: "leads.view", group: "Sales" },
  { href: "/admin/customers", label: "Customers", icon: "Users", perm: "customers.view", group: "Sales" },
  { href: "/admin/vehicles", label: "Vehicles", icon: "Car", perm: "customers.view", group: "Sales" },
  { href: "/admin/properties", label: "Properties", icon: "Building2", perm: "customers.view", group: "Sales" },
  { href: "/admin/estimates", label: "Estimates", icon: "FileText", perm: "estimates.view", group: "Sales" },
  { href: "/admin/fleet", label: "Fleet Accounts", icon: "Truck", perm: "fleet.view", group: "Sales" },
  { href: "/admin/jobs", label: "Jobs", icon: "Wrench", perm: "jobs.view", group: "Operations" },
  { href: "/admin/production", label: "Production", icon: "Kanban", perm: "jobs.view", group: "Operations" },
  { href: "/admin/inventory", label: "Inventory", icon: "Boxes", perm: "inventory.view", group: "Operations" },
  { href: "/admin/purchase-orders", label: "Purchase Orders", icon: "ClipboardList", perm: "purchasing.view", group: "Operations" },
  { href: "/admin/suppliers", label: "Suppliers", icon: "Factory", perm: "purchasing.view", group: "Operations" },
  { href: "/admin/warranties", label: "Warranties", icon: "ShieldCheck", perm: "warranties.view", group: "Operations" },
  { href: "/admin/invoices", label: "Invoices", icon: "Receipt", perm: "invoices.view", group: "Finance" },
  { href: "/admin/payments", label: "Payments", icon: "CreditCard", perm: "payments.view", group: "Finance" },
  { href: "/admin/expenses", label: "Expenses", icon: "Wallet", perm: "financials.view", group: "Finance" },
  { href: "/admin/reports", label: "Reports", icon: "BarChart3", perm: "reports.view", group: "Finance" },
  { href: "/admin/marketing", label: "Marketing", icon: "Megaphone", perm: "marketing.view", group: "Growth" },
  { href: "/admin/reputation", label: "Reputation", icon: "Star", perm: "reputation.view", group: "Growth" },
  { href: "/admin/automations", label: "Automations", icon: "Workflow", perm: "automations.view", group: "Growth" },
  { href: "/admin/cms", label: "Website CMS", icon: "PanelsTopLeft", perm: "cms.view", group: "Growth" },
  { href: "/admin/ai", label: "AI Assistant", icon: "Sparkles", perm: "ai.view", group: "Growth" },
  { href: "/admin/employees", label: "Employees", icon: "IdCard", perm: "employees.view", group: "Admin" },
  { href: "/admin/settings", label: "Settings", icon: "Settings", perm: "settings.view", group: "Admin" },
];

export const QUICK_CREATE = [
  { href: "/admin/customers/new", label: "Customer", perm: "customers.create" as Permission },
  { href: "/admin/leads/new", label: "Lead", perm: "leads.create" as Permission },
  { href: "/admin/estimates/new", label: "Estimate", perm: "estimates.create" as Permission },
  { href: "/admin/calendar/new", label: "Appointment", perm: "calendar.create" as Permission },
  { href: "/admin/invoices/new", label: "Invoice", perm: "invoices.create" as Permission },
  { href: "/admin/tasks?new=1", label: "Task", perm: "tasks.create" as Permission },
  { href: "/admin/purchase-orders/new", label: "Purchase order", perm: "purchasing.create" as Permission },
];
