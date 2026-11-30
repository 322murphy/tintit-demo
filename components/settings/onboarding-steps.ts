/** Guided setup steps. Keys are stored in settings.onboarding.completedSteps. */
export const ONBOARDING_STEPS = [
  { key: "identity", title: "Business identity", description: "Your business name, phone, email and website." },
  { key: "branding", title: "Branding", description: "Colors, heading font and logo used across the website and documents." },
  { key: "locations", title: "Locations & hours", description: "Where you work and when customers can book." },
  { key: "employees", title: "Employees", description: "Invite your team and set their roles and skills." },
  { key: "services", title: "Services", description: "Choose which services you offer and show online." },
  { key: "films", title: "Film brands & products", description: "Add the film lines you actually install." },
  { key: "pricing", title: "Packages & vehicle classes", description: "Vehicle classes, coverage prices and packages." },
  { key: "bays", title: "Installation bays", description: "Bays per location so the scheduler never double-books." },
  { key: "durations", title: "Appointment duration rules", description: "Slot interval, buffers, lead time and booking horizon." },
  { key: "deposit", title: "Deposit policy", description: "How much is collected to secure a booking." },
  { key: "warranty", title: "Warranty policy", description: "Warranty text shown on certificates and the website." },
  { key: "tax", title: "Tax settings", description: "Sales tax rate per location and whether labor is taxable." },
  { key: "payments", title: "Payment integration", description: "Connect Stripe to accept deposits and payments online." },
  { key: "email", title: "Email integration", description: "Connect Resend so confirmations and receipts are delivered." },
  { key: "sms", title: "SMS integration", description: "Connect Twilio for reminders and two-way texting." },
  { key: "website", title: "Website content", description: "Review the home page, services and announcements." },
  { key: "legal", title: "Legal documents", description: "Review policy drafts with a qualified professional." },
] as const;

export type OnboardingStepKey = (typeof ONBOARDING_STEPS)[number]["key"];

export function onboardingIndex(key: string) {
  return ONBOARDING_STEPS.findIndex((s) => s.key === key);
}
