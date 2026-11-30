/** Demo-only staff accounts (seeded when DEMO_MODE is not "false"). */
export const DEMO_PASSWORD = "TintIt!demo2026";

export const DEMO_USERS = [
  { email: "owner@tintit.example", name: "Jordan Reyes", role: "owner", title: "Owner", locations: ["main", "north"], installer: false, cost: 0 },
  { email: "admin@tintit.example", name: "Sam Patel", role: "admin", title: "Office administrator", locations: ["main", "north"], installer: false, cost: 2600 },
  { email: "manager@tintit.example", name: "Marcus Lee", role: "manager", title: "General manager", locations: ["main"], installer: false, cost: 3200 },
  { email: "sales@tintit.example", name: "Sofia Alvarez", role: "sales", title: "Sales & service advisor", locations: ["main", "north"], installer: false, cost: 2200 },
  { email: "sales2@tintit.example", name: "Chris Ward", role: "sales", title: "Commercial sales", locations: ["main"], installer: false, cost: 2400 },
  { email: "installer@tintit.example", name: "Diego Ramirez", role: "installer", title: "Lead installer", locations: ["main"], installer: true, cost: 2800 },
  { email: "installer2@tintit.example", name: "Tyler Brooks", role: "installer", title: "Installer", locations: ["main"], installer: true, cost: 2300 },
  { email: "installer3@tintit.example", name: "Kenji Sato", role: "installer", title: "Installer", locations: ["north"], installer: true, cost: 2400 },
  { email: "inventory@tintit.example", name: "Priya Shah", role: "inventory_manager", title: "Inventory & purchasing", locations: ["main", "north"], installer: false, cost: 2400 },
  { email: "accounting@tintit.example", name: "Linda Chen", role: "accountant", title: "Bookkeeper", locations: ["main", "north"], installer: false, cost: 3000 },
  { email: "marketing@tintit.example", name: "Ella Morgan", role: "marketing", title: "Marketing", locations: ["main", "north"], installer: false, cost: 2600 },
] as const;

export const DEMO_CUSTOMER_EMAIL = "ashley.turner0@example.com";
export const DEMO_PARTNER_EMAIL = "partner@lonestar.example";
