/**
 * Permission catalog. Keys are "<module>.<action>". Roles store arrays of keys;
 * "*" grants everything. Enforcement happens server-side in requireStaff() and
 * in service functions — never only by hiding UI.
 */

export const MODULES = {
  dashboard: "Dashboard",
  inbox: "Inbox",
  calendar: "Calendar",
  leads: "Leads",
  customers: "Customers",
  estimates: "Estimates",
  jobs: "Jobs & production",
  invoices: "Invoices",
  payments: "Payments",
  inventory: "Inventory",
  purchasing: "Purchasing & suppliers",
  warranties: "Warranties",
  employees: "Employees",
  tasks: "Tasks",
  fleet: "Fleet accounts",
  marketing: "Marketing",
  reputation: "Reputation",
  automations: "Automations",
  cms: "Website CMS",
  ai: "AI assistant",
  reports: "Reports",
  financials: "Financial data (costs, margins)",
  settings: "Settings",
  audit: "Audit logs",
} as const;

export type ModuleKey = keyof typeof MODULES;
export const ACTIONS = ["view", "create", "update", "delete", "export", "approve"] as const;
export type Action = (typeof ACTIONS)[number];
export type Permission = `${ModuleKey}.${Action}` | "*";

const all = (m: ModuleKey) => ACTIONS.map((a) => `${m}.${a}` as Permission);
const crud = (m: ModuleKey) => (["view", "create", "update"] as Action[]).map((a) => `${m}.${a}` as Permission);
const view = (m: ModuleKey) => [`${m}.view` as Permission];

export type RoleDefinition = { key: string; name: string; description: string; allLocations: boolean; permissions: Permission[] };

export const DEFAULT_ROLES: RoleDefinition[] = [
  { key: "owner", name: "Business owner", description: "Full access to all functions, settings and financial data.", allLocations: true, permissions: ["*"] },
  {
    key: "admin",
    name: "Administrator",
    description: "Operational administration with configurable permissions.",
    allLocations: true,
    permissions: (Object.keys(MODULES) as ModuleKey[]).filter((m) => m !== "audit").flatMap(all).concat(view("audit")),
  },
  {
    key: "manager",
    name: "General manager",
    description: "Location performance, scheduling, operations and employee oversight.",
    allLocations: false,
    permissions: [
      ...view("dashboard"),
      ...all("inbox"),
      ...all("calendar"),
      ...all("leads"),
      ...all("customers"),
      ...all("estimates"),
      ...all("jobs"),
      ...crud("invoices"),
      ...crud("payments"),
      ...all("inventory"),
      ...crud("purchasing"),
      ...all("warranties"),
      ...crud("employees"),
      ...all("tasks"),
      ...crud("fleet"),
      ...view("marketing"),
      ...all("reputation"),
      ...view("automations"),
      ...view("ai"),
      ...view("reports"),
      "reports.export",
      ...view("financials"),
    ],
  },
  {
    key: "sales",
    name: "Sales representative",
    description: "Leads, customer communication, estimates, pipeline and bookings.",
    allLocations: false,
    permissions: [
      ...view("dashboard"),
      ...crud("inbox"),
      ...crud("calendar"),
      ...crud("leads"),
      ...crud("customers"),
      ...crud("estimates"),
      ...view("jobs"),
      ...view("invoices"),
      ...view("warranties"),
      ...crud("tasks"),
      ...view("fleet"),
      ...view("ai"),
    ],
  },
  {
    key: "installer",
    name: "Installer",
    description: "Assigned jobs, checklists, photos, materials and time tracking.",
    allLocations: false,
    permissions: ["jobs.view", "jobs.update", "calendar.view", "inventory.view", "tasks.view", "tasks.update"],
  },
  {
    key: "inventory_manager",
    name: "Inventory manager",
    description: "Products, stock, purchasing, suppliers and adjustments.",
    allLocations: false,
    permissions: [...view("dashboard"), ...all("inventory"), ...all("purchasing"), ...view("jobs"), ...crud("tasks"), ...view("financials")],
  },
  {
    key: "accountant",
    name: "Accountant",
    description: "Invoices, payments, expenses, reconciliation and exports.",
    allLocations: true,
    permissions: [
      ...view("dashboard"),
      ...all("invoices"),
      ...all("payments"),
      ...view("customers"),
      ...view("fleet"),
      ...view("jobs"),
      ...view("purchasing"),
      ...all("reports"),
      ...all("financials"),
      ...crud("tasks"),
    ],
  },
  {
    key: "marketing",
    name: "Marketing manager",
    description: "Website content, campaigns, analytics and reputation.",
    allLocations: true,
    permissions: [...view("dashboard"), ...all("marketing"), ...all("cms"), ...all("reputation"), ...view("customers"), ...view("leads"), ...view("reports"), ...crud("tasks"), ...view("automations")],
  },
  { key: "customer", name: "Customer", description: "Portal access to their own records only.", allLocations: false, permissions: [] },
  { key: "partner", name: "Dealer / fleet partner", description: "Portal access to their account's vehicles, jobs and invoices.", allLocations: false, permissions: [] },
];

export function hasPermission(perms: readonly string[], required: Permission | Permission[]) {
  if (perms.includes("*")) return true;
  const list = Array.isArray(required) ? required : [required];
  return list.every((p) => perms.includes(p));
}

export function hasAnyPermission(perms: readonly string[], required: Permission[]) {
  if (perms.includes("*")) return true;
  return required.some((p) => perms.includes(p));
}
