import { and, eq, gte, sql } from "drizzle-orm";
import type { DbOrTx } from "@/lib/db";
import { aiLogs } from "@/lib/db/schema";
import { FILM_TECHNOLOGY_LABELS, FILM_TECHNOLOGY_NOTES } from "@/lib/catalog/coverage";
import { aiProvider, phrase } from "@/lib/integrations/ai";
import { getSettings, type Settings } from "@/lib/settings";
import { formatPhone } from "@/lib/utils";
import { getLocations } from "./core";
import {
  compactHours,
  getFeatureFlags,
  listPublicFilms,
  listPublishedFaqs,
  listPublishedTintGuidance,
  listWebsiteServices,
  locationAddress,
  openStatus,
  serviceBySlug,
  zoneLabel,
} from "./site";

/**
 * Website assistant. Answers are built deterministically from published data
 * (FAQs, film technology notes, services, hours). It never states prices or
 * legal limits. An optional LLM may only re-phrase the facts it is given.
 */

export type AssistantLink = { label: string; href: string };
export type AssistantAnswer = { reply: string; links: AssistantLink[]; askContact: boolean; intent: string };

const STOP = new Set(
  "a an the is are am was were be been do does did you your yours i me my we our us to of for and or in on at it its this that these those can could would should will what how why when where which who with about from by as so if than then there here have has had get got any some much many just really please tell know want need like im ive dont doesnt".split(" "),
);

function stem(w: string) {
  if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith("ed")) return w.slice(0, -2);
  if (w.length > 4 && w.endsWith("es")) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

export function keywords(text: string) {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9%\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length > 1 && !STOP.has(w))
        .map(stem),
    ),
  );
}

/** Untrusted visitor text: strip control characters, collapse whitespace, cap length. */
export function sanitizeQuestion(input: string) {
   
  return input.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 1000);
}

const RE = {
  greeting: /^(hi|hello|hey|howdy|yo|good (morning|afternoon|evening))\b[\s!.?]*$/i,
  legal: /\b(legal|illegal|laws?|allowed|ticket|police|limits?|regulations?|complian(t|ce)|exempt(ion)?s?|medical)\b|how dark|darkest/i,
  price: /\b(prices?|pricing|costs?|costing|charges?|rates?|expensive|cheap|afford|budget|estimates?|quotes?|dollars?|fees?)\b|how much|\$/i,
  booking: /\b(book|booking|appointments?|schedul(e|ing)|reserve|availability|available|slots?)\b/i,
  hours: /\b(hours|open|opens|close|closed|closing|locations?|address|where|directions|located|near(est)?|studios?)\b|what time/i,
  film: /\b(ceramic|carbon|ir|infrared|dyed|films?|heat|uv|vlt|shades?|differen(ce|t)|technolog(y|ies)|warrant(y|ies))\b/i,
  services: /\b(services?|offer|offering|residential|home|house|commercial|office|business|storefront|fleet|dealers?|dealership|windshield|removal|remove|sunroof|ppf|paint protection|coating|security|privacy|decorative|headlights?)\b|do you (do|tint|install|work)/i,
  human: /\b(call me|contact me|call back|callback|talk to|speak (to|with)|human|person|representative|agent)\b/i,
};

type Ctx = {
  db: DbOrTx;
  orgId: string;
  settings: Settings;
  flags: Record<string, boolean>;
};

function phoneLine(s: Settings) {
  return s.company.phone ? ` You can also call us at ${formatPhone(s.company.phone)}.` : "";
}

async function bestFaq(ctx: Ctx, q: string[]) {
  const faqs = await listPublishedFaqs(ctx.db, ctx.orgId, { assistantOnly: true });
  let best: { faq: (typeof faqs)[number]; overlap: number; ratio: number } | null = null;
  for (const f of faqs) {
    const fq = keywords(f.question);
    const fa = keywords(f.answer);
    const overlap = q.filter((w) => fq.includes(w)).length + 0.25 * q.filter((w) => !fq.includes(w) && fa.includes(w)).length;
    const ratio = fq.length ? q.filter((w) => fq.includes(w)).length / fq.length : 0;
    if (!best || overlap > best.overlap || (overlap === best.overlap && ratio > best.ratio)) best = { faq: f, overlap, ratio };
  }
  return best;
}

async function legalAnswer(ctx: Ctx): Promise<AssistantAnswer> {
  const rows = await listPublishedTintGuidance(ctx.db, ctx.orgId);
  if (!rows.length) {
    return {
      intent: "legal",
      reply: `We haven't published verified tint guidance for your area yet, so I can't tell you a legal limit. Rules differ by state and by window, and some exemptions need paperwork. Our team can talk it through with you before you choose a shade.${phoneLine(ctx.settings)}`,
      links: [{ label: "Ask our team", href: "/contact" }],
      askContact: true,
    };
  }
  const lines = rows.map((g) => {
    const parts = [
      g.frontSideVlt != null ? `front sides ${g.frontSideVlt}% VLT` : null,
      g.rearSideVlt != null ? `rear sides ${g.rearSideVlt}% VLT` : null,
      g.rearWindowVlt != null ? `rear window ${g.rearWindowVlt}% VLT` : null,
      g.windshieldRule ? `windshield: ${g.windshieldRule}` : null,
    ].filter(Boolean);
    return `• ${g.jurisdiction}: ${parts.join(", ") || g.summary}${g.effectiveOn ? ` (effective ${g.effectiveOn})` : ""}`;
  });
  return {
    intent: "legal",
    reply: `Here is the tint guidance our team has verified and published:\n${lines.join("\n")}\n\nRules can change and exemptions exist — vehicle owners are responsible for compliance. Each entry links to its official source on the visualizer page.`,
    links: [{ label: "See guidance & sources", href: "/visualizer#guidance" }],
    askContact: false,
  };
}

function priceAnswer(ctx: Ctx): AssistantAnswer {
  const links: AssistantLink[] = [{ label: "Instant quote", href: "/quote" }];
  if (ctx.settings.pricing.showPricesPublicly) links.push({ label: "Price guide", href: "/pricing" });
  return {
    intent: "price",
    reply: "Price depends on your vehicle, which windows you tint and the film you choose, so I won't guess a number here. The instant quote calculates your exact price in about two minutes — no account needed.",
    links,
    askContact: false,
  };
}

function bookingAnswer(ctx: Ctx): AssistantAnswer {
  if (ctx.flags.online_booking === false) {
    return {
      intent: "booking",
      reply: `Online booking is paused right now. Leave your name and number and we'll find a time with you.${phoneLine(ctx.settings)}`,
      links: [{ label: "Contact us", href: "/contact" }],
      askContact: true,
    };
  }
  const deposit = ctx.settings.pricing.requireDepositToBook && ctx.settings.pricing.depositType !== "none" ? " A deposit secures your time and is applied to your invoice." : "";
  return {
    intent: "booking",
    reply: `You can book online: choose a location and an open time, and you'll get a confirmation right away.${deposit} Most people start with an instant quote so the right time is reserved.`,
    links: [
      { label: "Book online", href: "/book" },
      { label: "Instant quote", href: "/quote" },
    ],
    askContact: false,
  };
}

async function hoursAnswer(ctx: Ctx): Promise<AssistantAnswer> {
  const locs = await getLocations(ctx.db, ctx.orgId, { activeOnly: true });
  if (!locs.length) return { intent: "hours", reply: `Our location details aren't published yet.${phoneLine(ctx.settings)}`, links: [{ label: "Contact us", href: "/contact" }], askContact: true };
  const parts = locs.map((l) => {
    const addr = locationAddress(l).full;
    const hours = compactHours(l.hours)
      .map((h) => `${h.days} ${h.label}`)
      .join("; ");
    return `${l.name}${addr ? ` — ${addr}` : ""}\n${openStatus(l.hours, l.timezone).label}. Hours (${zoneLabel(l.timezone)}): ${hours}.${l.phone ? ` Phone ${formatPhone(l.phone)}.` : ""}`;
  });
  return { intent: "hours", reply: parts.join("\n\n"), links: [{ label: "Locations & directions", href: "/locations" }], askContact: false };
}

async function filmAnswer(ctx: Ctx, text: string): Promise<AssistantAnswer> {
  const films = await listPublicFilms(ctx.db, ctx.orgId, "automotive");
  const lower = text.toLowerCase();
  const asked = [/\bir\b|infrared|ir ceramic/.test(lower) ? "ir_ceramic" : null, /ceramic/.test(lower) ? "ceramic" : null, /carbon/.test(lower) ? "carbon" : null, /dyed/.test(lower) ? "dyed" : null].filter(Boolean) as string[];
  const techs = Array.from(new Set(asked.length ? asked : films.map((f) => f.technology))).filter((t) => FILM_TECHNOLOGY_NOTES[t]);
  const lines = techs.map((t) => {
    const names = films.filter((f) => f.technology === t).map((f) => f.name);
    return `${FILM_TECHNOLOGY_LABELS[t] ?? t}${names.length ? ` (${names.join(", ")})` : ""}: ${FILM_TECHNOLOGY_NOTES[t]}`;
  });
  const vlt = /vlt|dark|shade|heat/.test(lower) ? "\n\nShade (VLT) describes how dark film looks; heat rejection depends on the film's construction, so a lighter ceramic film can feel cooler than a darker basic film." : "";
  return {
    intent: "film",
    reply: `${lines.join("\n\n")}${vlt}\n\nWe only share performance numbers from verified manufacturer spec sheets.`,
    links: [
      { label: "Compare films", href: "/films" },
      ...(ctx.flags.visualizer !== false ? [{ label: "Preview shades", href: "/visualizer" }] : []),
    ],
    askContact: false,
  };
}

async function servicesAnswer(ctx: Ctx, text: string): Promise<AssistantAnswer> {
  const lower = text.toLowerCase();
  const notOffered: string[] = [];
  for (const [re, slug, label] of [
    [/\bppf\b|paint protection/, "paint-protection-film", "Paint protection film"],
    [/ceramic coating|\bcoating\b/, "ceramic-coating", "Ceramic coating"],
  ] as const) {
    if (re.test(lower)) {
      const svc = await serviceBySlug(ctx.db, ctx.orgId, slug);
      if (!svc || !svc.isEnabled) notOffered.push(label);
    }
  }
  const groups = await listWebsiteServices(ctx.db, ctx.orgId);
  const list = groups.map((g) => `${g.name}: ${g.services.map((s) => s.name).join(", ")}`).join("\n");
  const links = groups
    .flatMap((g) => g.services)
    .filter((s) => s.href)
    .slice(0, 4)
    .map((s) => ({ label: s.name, href: s.href! }));
  return {
    intent: "services",
    reply: `${notOffered.length ? `${notOffered.join(" and ")} ${notOffered.length > 1 ? "aren't" : "isn't"} currently offered. ` : ""}Here's what we do:\n${list}`,
    links,
    askContact: false,
  };
}

async function monthSpendCents(db: DbOrTx, orgId: string) {
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${aiLogs.costCents}), 0)::int` })
    .from(aiLogs)
    .where(and(eq(aiLogs.orgId, orgId), gte(aiLogs.createdAt, start)));
  return row?.total ?? 0;
}

/** Routes a visitor question to a deterministic answer and logs the exchange. */
export async function answerPublicQuestion(db: DbOrTx, orgId: string, rawQuestion: string): Promise<AssistantAnswer & { provider: string }> {
  const question = sanitizeQuestion(rawQuestion);
  const settings = await getSettings(db, orgId);
  const flags = await getFeatureFlags(db, orgId);
  const ctx: Ctx = { db, orgId, settings, flags };
  const q = keywords(question);

  let answer: AssistantAnswer;
  if (!q.length || RE.greeting.test(question)) {
    answer = {
      intent: "greeting",
      reply: "Hi! I can help with film types, services, hours and how pricing works. What would you like to know?",
      links: [
        { label: "Instant quote", href: "/quote" },
        { label: "Compare films", href: "/films" },
      ],
      askContact: false,
    };
  } else if (RE.legal.test(question)) {
    answer = await legalAnswer(ctx);
  } else if (RE.price.test(question)) {
    answer = priceAnswer(ctx);
  } else {
    const faq = await bestFaq(ctx, q);
    if (faq && faq.overlap >= 2 && faq.ratio >= 0.5) {
      answer = { intent: "faq", reply: faq.faq.answer, links: RE.booking.test(question) ? [{ label: "Book online", href: "/book" }] : [{ label: "More answers", href: "/faq" }], askContact: false };
    } else if (RE.booking.test(question)) {
      answer = bookingAnswer(ctx);
    } else if (RE.hours.test(question)) {
      answer = await hoursAnswer(ctx);
    } else if (RE.film.test(question)) {
      answer = await filmAnswer(ctx, question);
    } else if (RE.services.test(question)) {
      answer = await servicesAnswer(ctx, question);
    } else if (faq && faq.overlap >= 2) {
      answer = { intent: "faq", reply: faq.faq.answer, links: [{ label: "More answers", href: "/faq" }], askContact: false };
    } else {
      answer = {
        intent: RE.human.test(question) ? "handoff" : "fallback",
        reply: `I don't have a published answer for that one. Leave your name and number and a team member will follow up.${phoneLine(settings)}`,
        links: [{ label: "Contact form", href: "/contact" }],
        askContact: true,
      };
    }
  }

  let provider = "rules";
  let usage = { inputTokens: 0, outputTokens: 0, costCents: 0 };
  if (aiProvider() && settings.ai.publicEnabled && (await monthSpendCents(db, orgId)) < settings.ai.monthlyBudgetCents) {
    const r = await phrase(question, answer.reply);
    const unsafe = !r?.text || (answer.intent === "price" && /\$\s?\d|\d+\s?(dollars|usd)\b/i.test(r.text)) || (answer.intent === "legal" && /\d+\s?%/.test(r.text) && !/\d+\s?%/.test(answer.reply));
    if (r && !unsafe) {
      answer = { ...answer, reply: r.text.trim() };
      provider = r.provider;
      usage = { inputTokens: r.inputTokens, outputTokens: r.outputTokens, costCents: r.costCents };
    }
  }

  await db.insert(aiLogs).values({ orgId, surface: "public", prompt: question, intent: answer.intent, tools: [answer.intent], response: answer.reply, provider, ...usage });
  return { ...answer, provider };
}

/** Records the assistant hand-off in the AI log (the lead itself is created by submitInquiry). */
export async function logAssistantHandoff(db: DbOrTx, orgId: string, question: string, reply: string) {
  await db.insert(aiLogs).values({ orgId, surface: "public", prompt: sanitizeQuestion(question) || "(contact request)", intent: "contact_capture", tools: ["capture_lead"], response: reply, provider: "rules" });
}
