"use server";

import { z } from "zod";
import { getDb } from "@/lib/db";
import { runAction, zf, type ActionState } from "@/lib/action";
import { clientIp } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { badRequest } from "@/lib/errors";
import { kickJobs } from "@/lib/jobs-runner";
import { getLocations, getPublicOrg } from "@/lib/services/core";
import { INQUIRY_TOPICS, submitInquiry, type InquiryTopic } from "@/lib/services/site";

const ATTR_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "ref", "landing"];

const schema = z.object({
  name: zf.req("Name", 120),
  email: zf.email(),
  phone: zf.optStr(30),
  topic: z.enum(INQUIRY_TOPICS.map((t) => t.value) as [InquiryTopic, ...InquiryTopic[]], { errorMap: () => ({ message: "Choose a topic" }) }),
  message: zf.req("Message", 4000),
  preferredContact: z.enum(["email", "sms", "phone"]),
  locationId: zf.optUuid(),
  marketingEmail: zf.bool(),
  marketingSms: zf.bool(),
  attribution: zf.optStr(2000),
  company_website: z.string().max(500).optional(),
});

function parseAttribution(raw: string | null) {
  if (!raw) return {};
  try {
    const obj = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const k of ATTR_KEYS) if (typeof obj[k] === "string" && obj[k]) out[k] = (obj[k] as string).slice(0, 120);
    return out;
  } catch {
    return {};
  }
}

export async function submitContact(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(schema, form, async (input) => {
    if (input.company_website) return { message: "Thanks — we received your message." };
    const ip = await clientIp();
    const limit = rateLimit(`contact:${ip}`, 5, 600);
    if (!limit.ok) throw badRequest("You've sent several messages in a short time. Please wait a few minutes, or give us a call.");

    const digits = (input.phone ?? "").replace(/\D/g, "");
    if (input.phone && digits.length < 10) throw badRequest("Enter a valid phone number.", { phone: "Enter a 10-digit phone number" });
    if (!input.email && !input.phone) throw badRequest("Add an email or phone number so we can reply.", { email: "Email or phone required", phone: "Email or phone required" });
    if (input.preferredContact === "email" && !input.email) throw badRequest("Add your email, or choose a different contact method.", { email: "Required for email replies" });
    if (input.preferredContact !== "email" && !input.phone) throw badRequest("Add your phone number, or choose email.", { phone: "Required for calls and texts" });

    const db = await getDb();
    const org = await getPublicOrg(db);
    const locations = await getLocations(db, org.id, { activeOnly: true });
    const locationId = input.locationId && locations.some((l) => l.id === input.locationId) ? input.locationId : null;

    await db.transaction(async (tx) =>
      submitInquiry(tx, org.id, {
        name: input.name,
        email: input.email,
        phone: input.phone,
        topic: input.topic,
        message: input.message,
        preferredContact: input.preferredContact,
        locationId,
        marketingEmailOptIn: input.marketingEmail,
        marketingSmsOptIn: input.marketingSms,
        utm: parseAttribution(input.attribution),
        ip,
        source: "website",
      }),
    );
    kickJobs();
    return { message: "Thanks — we received your message and will reply soon.", data: { topic: input.topic } };
  });
}
