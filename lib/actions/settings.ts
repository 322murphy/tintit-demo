"use server";

import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { automations, templates, settings, packages, addons, pricingRules, faqs, cmsPages } from "@/lib/db/schema";
import { requireStaff } from "@/lib/actions/auth";
import { assertCan } from "@/lib/auth/permissions";
import { DEFAULT_COMPANY, type CompanySettings } from "@/lib/settings";

export async function saveCompanySettings(formData: FormData) {
  const user = await requireStaff();
  assertCan(user.role, "settings.write");
  const current = DEFAULT_COMPANY;
  const value: CompanySettings = {
    ...current,
    name: String(formData.get("name") || current.name),
    phone: String(formData.get("phone") || ""),
    email: String(formData.get("email") || ""),
    website: String(formData.get("website") || ""),
    addressLine1: String(formData.get("addressLine1") || ""),
    city: String(formData.get("city") || ""),
    state: String(formData.get("state") || ""),
    postalCode: String(formData.get("postalCode") || ""),
    timezone: String(formData.get("timezone") || current.timezone),
    taxRateBps: Number(formData.get("taxRateBps") || current.taxRateBps),
    depositType: String(formData.get("depositType") || current.depositType) as CompanySettings["depositType"],
    depositPercent: Number(formData.get("depositPercent") || current.depositPercent),
    depositFlatCents: Number(formData.get("depositFlatCents") || current.depositFlatCents),
    reviewDelayHours: Number(formData.get("reviewDelayHours") || current.reviewDelayHours),
    reviewUrl: String(formData.get("reviewUrl") || ""),
  };
  const db = await getDb();
  await db
    .insert(settings)
    .values({ key: "company", value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
}

export async function toggleAutomation(id: string, enabled: boolean) {
  const user = await requireStaff();
  assertCan(user.role, "settings.write");
  await (await getDb()).update(automations).set({ enabled, updatedAt: new Date() }).where(eq(automations.id, id));
}

export async function saveTemplate(formData: FormData) {
  const user = await requireStaff();
  assertCan(user.role, "settings.write");
  const id = String(formData.get("id"));
  await (await getDb())
    .update(templates)
    .set({
      name: String(formData.get("name")),
      subject: String(formData.get("subject") || "") || null,
      body: String(formData.get("body")),
      updatedAt: new Date(),
    })
    .where(eq(templates.id, id));
}

export async function saveCmsPage(formData: FormData) {
  const user = await requireStaff();
  assertCan(user.role, "settings.write");
  const id = String(formData.get("id"));
  await (await getDb())
    .update(cmsPages)
    .set({
      title: String(formData.get("title")),
      seoTitle: String(formData.get("seoTitle") || "") || null,
      seoDescription: String(formData.get("seoDescription") || "") || null,
      body: { headline: String(formData.get("headline") || ""), html: String(formData.get("html") || "") },
      updatedAt: new Date(),
    })
    .where(eq(cmsPages.id, id));
}

export async function savePackagePrice(formData: FormData) {
  const user = await requireStaff();
  assertCan(user.role, "settings.write");
  const id = String(formData.get("id"));
  await (await getDb())
    .update(pricingRules)
    .set({ priceCents: Number(formData.get("priceCents")), updatedAt: new Date() })
    .where(eq(pricingRules.id, id));
}

export async function saveFaq(formData: FormData) {
  const user = await requireStaff();
  assertCan(user.role, "settings.write");
  const id = String(formData.get("id") || "");
  const db = await getDb();
  if (id) {
    await db
      .update(faqs)
      .set({ question: String(formData.get("question")), answer: String(formData.get("answer")) })
      .where(eq(faqs.id, id));
  } else {
    await db.insert(faqs).values({
      question: String(formData.get("question")),
      answer: String(formData.get("answer")),
    });
  }
}

export async function saveAddonPrice(formData: FormData) {
  const user = await requireStaff();
  assertCan(user.role, "settings.write");
  await (await getDb())
    .update(addons)
    .set({ defaultPriceCents: Number(formData.get("defaultPriceCents")), updatedAt: new Date() })
    .where(eq(addons.id, String(formData.get("id"))));
}

export async function savePackageMeta(formData: FormData) {
  const user = await requireStaff();
  assertCan(user.role, "settings.write");
  await (await getDb())
    .update(packages)
    .set({
      name: String(formData.get("name")),
      description: String(formData.get("description") || ""),
      updatedAt: new Date(),
    })
    .where(eq(packages.id, String(formData.get("id"))));
}
