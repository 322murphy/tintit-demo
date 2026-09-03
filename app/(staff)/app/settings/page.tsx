import { getDb } from "@/lib/db";
import { automations, cmsPages, faqs, packages, pricingRules, templates, vehicleClasses } from "@/lib/db/schema";
import { getCompanySettings } from "@/lib/settings";
import { saveCmsPage, saveCompanySettings, saveFaq, savePackagePrice, saveTemplate, toggleAutomation } from "@/lib/actions/settings";
import { integrationStatus } from "@/lib/env";

export default async function SettingsPage() {
  const company = await getCompanySettings();
  const db = await getDb();
  const [autoRows, templateRows, cmsRows, faqRows, pkgRows, classRows, ruleRows] = await Promise.all([
    db.select().from(automations),
    db.select().from(templates),
    db.select().from(cmsPages),
    db.select().from(faqs),
    db.select().from(packages),
    db.select().from(vehicleClasses),
    db.select().from(pricingRules),
  ]);
  const integrations = integrationStatus();
  return (
    <div className="space-y-10">
      <h1 className="text-2xl font-black">Settings</h1>
      <section>
        <h2 className="font-bold">Integrations</h2>
        <ul className="mt-2 text-sm">
          {Object.entries(integrations).map(([k, v]) => (
            <li key={k}>
              {k}: {v ? <span className="text-emerald-300">configured</span> : <span className="text-amber-300">not configured</span>}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="font-bold">Company</h2>
        <form action={saveCompanySettings} className="mt-3 grid gap-2 md:grid-cols-2">
          {(
            [
              ["name", company.name],
              ["phone", company.phone],
              ["email", company.email],
              ["website", company.website],
              ["addressLine1", company.addressLine1],
              ["city", company.city],
              ["state", company.state],
              ["postalCode", company.postalCode],
              ["timezone", company.timezone],
              ["taxRateBps", String(company.taxRateBps)],
              ["depositType", company.depositType],
              ["depositPercent", String(company.depositPercent)],
              ["reviewDelayHours", String(company.reviewDelayHours)],
              ["reviewUrl", company.reviewUrl],
            ] as const
          ).map(([name, value]) => (
            <label key={name} className="text-sm">
              {name}
              <input name={name} defaultValue={value} className="mt-1 h-9 w-full rounded border border-white/15 bg-black px-2" />
            </label>
          ))}
          <button className="rounded bg-[#F5C400] px-3 py-2 font-bold text-black">Save company</button>
        </form>
      </section>
      <section>
        <h2 className="font-bold">Pricing rules</h2>
        <ul className="mt-2 space-y-2 text-sm">
          {ruleRows.slice(0, 40).map((rule) => (
            <li key={rule.id}>
              <form action={savePackagePrice} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="id" value={rule.id} />
                <span className="w-48 truncate">
                  {classRows.find((c) => c.id === rule.vehicleClassId)?.name} {pkgRows.find((p) => p.id === rule.packageId)?.name} {rule.coverage}
                </span>
                <input name="priceCents" defaultValue={rule.priceCents} className="h-8 w-24 rounded bg-black px-2" />
                <button className="text-[#F5C400]">Save</button>
              </form>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="font-bold">Automations</h2>
        <ul className="mt-2 space-y-2 text-sm">
          {autoRows.map((a) => (
            <li key={a.id} className="flex items-center justify-between rounded border border-white/10 p-2">
              <span>
                {a.name} · {a.trigger}
              </span>
              <form
                action={async () => {
                  "use server";
                  await toggleAutomation(a.id, !a.enabled);
                }}
              >
                <button className="text-[#F5C400]">{a.enabled ? "Disable" : "Enable"}</button>
              </form>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="font-bold">Templates</h2>
        {templateRows.map((t) => (
          <form key={t.id} action={saveTemplate} className="mt-3 space-y-2 rounded border border-white/10 p-3">
            <input type="hidden" name="id" value={t.id} />
            <input name="name" defaultValue={t.name} className="h-8 w-full rounded bg-black px-2" />
            <input name="subject" defaultValue={t.subject ?? ""} className="h-8 w-full rounded bg-black px-2" />
            <textarea name="body" defaultValue={t.body} className="min-h-20 w-full rounded bg-black p-2 text-sm" />
            <button className="text-sm text-[#F5C400]">Save template</button>
          </form>
        ))}
      </section>
      <section>
        <h2 className="font-bold">Website CMS</h2>
        {cmsRows.map((p) => (
          <form key={p.id} action={saveCmsPage} className="mt-3 space-y-2 rounded border border-white/10 p-3">
            <input type="hidden" name="id" value={p.id} />
            <p className="text-xs text-white/40">{p.slug}</p>
            <input name="title" defaultValue={p.title} className="h-8 w-full rounded bg-black px-2" />
            <input name="seoTitle" defaultValue={p.seoTitle ?? ""} className="h-8 w-full rounded bg-black px-2" />
            <input name="seoDescription" defaultValue={p.seoDescription ?? ""} className="h-8 w-full rounded bg-black px-2" />
            <input name="headline" defaultValue={String((p.body as { headline?: string }).headline ?? "")} className="h-8 w-full rounded bg-black px-2" />
            <button className="text-sm text-[#F5C400]">Save page</button>
          </form>
        ))}
        <h3 className="mt-6 font-semibold">FAQs</h3>
        {faqRows.map((f) => (
          <form key={f.id} action={saveFaq} className="mt-2 space-y-2">
            <input type="hidden" name="id" value={f.id} />
            <input name="question" defaultValue={f.question} className="h-8 w-full rounded bg-black px-2" />
            <textarea name="answer" defaultValue={f.answer} className="min-h-16 w-full rounded bg-black p-2" />
            <button className="text-sm text-[#F5C400]">Save FAQ</button>
          </form>
        ))}
      </section>
    </div>
  );
}
