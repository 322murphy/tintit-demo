/** Exportable entities for Settings → Data. */
export const EXPORT_ENTITIES = [
  { key: "customers", label: "Customers" },
  { key: "leads", label: "Leads" },
  { key: "vehicles", label: "Vehicles" },
  { key: "estimates", label: "Estimates" },
  { key: "jobs", label: "Jobs" },
  { key: "appointments", label: "Appointments" },
  { key: "invoices", label: "Invoices" },
  { key: "payments", label: "Payments" },
  { key: "warranties", label: "Warranties" },
  { key: "inventory", label: "Inventory items" },
  { key: "films", label: "Film products" },
  { key: "services", label: "Services" },
  { key: "consent", label: "Consent records" },
  { key: "audit", label: "Audit log (last 5,000)" },
] as const;

export type ExportEntity = (typeof EXPORT_ENTITIES)[number]["key"];
