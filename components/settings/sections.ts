/**
 * Settings navigation catalog. Plain module (no "use client") so both the
 * server layout and the client nav can import it.
 *  - access "update": settings.view to see, settings.update to save
 *  - access "sensitive": settings.approve (owner/admin) to see and save
 *  - access "owner": business owner only
 *  - access "audit": audit.view
 */
export type SettingsAccess = "update" | "sensitive" | "owner" | "audit";

export type SettingsSection = { key: string; label: string; group: string; description: string; access: SettingsAccess };

export const SETTINGS_SECTIONS: SettingsSection[] = [
  { key: "company", label: "Company profile", group: "Business", description: "Name, contact details, social links and review link.", access: "update" },
  { key: "branding", label: "Branding", group: "Business", description: "Brand colors, heading font, logo and favicon.", access: "update" },
  { key: "regional", label: "Regional", group: "Business", description: "Business time zone, currency and locale.", access: "update" },
  { key: "locations", label: "Locations", group: "Business", description: "Addresses, hours, tax, booking rules, bays and closures.", access: "update" },

  { key: "services", label: "Services", group: "Catalog & pricing", description: "What you sell, how it is priced and where it appears.", access: "update" },
  { key: "films", label: "Film products", group: "Catalog & pricing", description: "Manufacturers, film lines, shades, costs and verified specs.", access: "update" },
  { key: "vehicle-pricing", label: "Vehicle classes & pricing", group: "Catalog & pricing", description: "Classes, coverage price grid, overrides, packages and discount codes.", access: "update" },
  { key: "pricing", label: "Pricing & payments", group: "Catalog & pricing", description: "Deposits, minimums, quote validity and payment provider.", access: "update" },
  { key: "architectural", label: "Residential & commercial", group: "Catalog & pricing", description: "Labor, waste, overhead and access fees for flat-glass estimates.", access: "update" },

  { key: "documents", label: "Estimates & invoices", group: "Operations", description: "Estimate terms and document numbering.", access: "update" },
  { key: "booking", label: "Booking", group: "Operations", description: "Cancellation window and per-location booking rules.", access: "update" },
  { key: "workflow", label: "Installation workflow", group: "Operations", description: "Check-in and quality inspection checklists.", access: "update" },
  { key: "warranty", label: "Warranty templates", group: "Operations", description: "Warranty policy text and per-film warranty labels.", access: "update" },

  { key: "templates", label: "Notification templates", group: "Communication", description: "Email and SMS templates with variables and live preview.", access: "update" },
  { key: "notifications", label: "Notifications", group: "Communication", description: "Reminders, staff alerts, quiet hours and review invitations.", access: "update" },
  { key: "automations", label: "Automations", group: "Communication", description: "Event-driven workflows and their live/test status.", access: "update" },
  { key: "marketing", label: "Marketing preferences", group: "Communication", description: "Campaign quiet hours and approval rules.", access: "update" },

  { key: "ai", label: "AI assistant", group: "Website & growth", description: "Assistant toggles, monthly budget and provider status.", access: "update" },
  { key: "analytics", label: "Analytics", group: "Website & growth", description: "Measurement IDs and consent requirement.", access: "update" },
  { key: "legal", label: "Legal & policies", group: "Website & growth", description: "Policy drafts and legal review sign-off.", access: "update" },

  { key: "roles", label: "Roles & permissions", group: "Security & data", description: "What each role can see and change.", access: "sensitive" },
  { key: "security", label: "Security", group: "Security & data", description: "Sessions, sign-in history and password policy.", access: "sensitive" },
  { key: "integrations", label: "Integrations", group: "Security & data", description: "Provider status and connection tests.", access: "sensitive" },
  { key: "data", label: "Data import & export", group: "Security & data", description: "CSV/JSON exports and imports.", access: "sensitive" },
  { key: "audit", label: "Audit log", group: "Security & data", description: "Who changed what, with before/after values.", access: "audit" },
  { key: "flags", label: "Feature flags", group: "Security & data", description: "Turn optional features on or off.", access: "update" },
  { key: "sample-data", label: "Sample data", group: "Security & data", description: "Review and remove demo records before go-live.", access: "owner" },
];

export const SETTINGS_GROUPS = Array.from(new Set(SETTINGS_SECTIONS.map((s) => s.group)));

export function sectionByKey(key: string) {
  return SETTINGS_SECTIONS.find((s) => s.key === key);
}
