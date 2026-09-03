import { eq } from "drizzle-orm";
import { getDb, isDbConfigured } from "@/lib/db";
import { settings } from "@/lib/db/schema";

export type CompanySettings = {
  name: string;
  legalName: string;
  phone: string;
  email: string;
  website: string;
  addressLine1: string;
  city: string;
  state: string;
  postalCode: string;
  timezone: string;
  taxRateBps: number;
  currency: string;
  depositType: "none" | "flat" | "percentage";
  depositFlatCents: number;
  depositPercent: number;
  reviewDelayHours: number;
  reviewUrl: string;
  warrantyEnabled: boolean;
  brandPrimary: string;
  brandBackground: string;
};

export const DEFAULT_COMPANY: CompanySettings = {
  name: "TINT it",
  legalName: "TINT it",
  phone: "",
  email: "",
  website: "",
  addressLine1: "",
  city: "",
  state: "",
  postalCode: "",
  timezone: "America/Chicago",
  taxRateBps: 825,
  currency: "USD",
  depositType: "percentage",
  depositPercent: 25,
  depositFlatCents: 0,
  reviewDelayHours: 48,
  reviewUrl: "",
  warrantyEnabled: true,
  brandPrimary: "#F5C400",
  brandBackground: "#0A0A0A",
};

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  if (!isDbConfigured()) return fallback;
  const db = await getDb();
  const [row] = await db.select().from(settings).where(eq(settings.key, key)).limit(1);
  if (!row) return fallback;
  return row.value as T;
}

export async function setSetting(key: string, value: unknown) {
  const db = await getDb();
  await db
    .insert(settings)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
}

export async function getCompanySettings(): Promise<CompanySettings> {
  return getSetting<CompanySettings>("company", DEFAULT_COMPANY);
}

export function calcDeposit(totalCents: number, company: CompanySettings) {
  if (company.depositType === "none") return 0;
  if (company.depositType === "flat") return Math.min(company.depositFlatCents, totalCents);
  return Math.round(totalCents * (company.depositPercent / 100));
}

export function calcTax(subtotalMinusDiscount: number, company: CompanySettings) {
  return Math.round(subtotalMinusDiscount * (company.taxRateBps / 10000));
}
