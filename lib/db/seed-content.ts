import type { CmsSection } from "./schema";

/**
 * Starter website content. Everything here is editable in Admin → Website CMS.
 * No certifications, history, statistics, reviews or manufacturer affiliations
 * are claimed. Legal pages are drafts that require qualified review.
 */

let n = 0;
const s = (type: string, props: Record<string, unknown>): CmsSection => ({ id: `s${++n}`, type, props });

export const DRAFT_LEGAL_NOTICE = "Draft provided as a starting point. Have a qualified professional review before publishing.";

export const POLICIES = {
  cancellationPolicy:
    "You can reschedule or cancel online up to 24 hours before your appointment. Deposits for appointments cancelled with at least 24 hours' notice can be applied to a rescheduled appointment. Late cancellations and missed appointments may forfeit the deposit.",
  refundPolicy:
    "Deposits are applied to your final invoice. If we cannot complete your installation, the deposit is refunded to the original payment method. Refund timing depends on your bank or card issuer.",
  warrantyPolicy:
    "Warranty coverage depends on the film installed and is shown on your digital warranty certificate. Coverage applies to the original purchaser for the vehicle or property listed and excludes damage from abrasive cleaning, impacts, vandalism and glass breakage.",
  estimateTerms:
    "Prices are based on the vehicle or property details provided. Final pricing may change if the vehicle, glass or existing film differs from what was described. Estimates are valid until the expiration date shown.",
  bookingTerms: "By booking you agree to our cancellation policy and authorize us to contact you about this appointment by text and email.",
  privacyPolicy:
    "We collect the contact, vehicle and property details you provide to prepare quotes, schedule service, process payments and provide warranty support. We do not sell personal information. Payment card details are processed by our payment provider and are never stored on our systems. Contact us to request a copy or deletion of your information.",
  termsOfService:
    "Use of this website and our online tools is subject to these terms. Visualizations are approximations and do not predict the final installed appearance. Window tint regulations vary by jurisdiction; the vehicle owner is responsible for compliance.",
  accessibilityStatement:
    "We aim for this website to meet WCAG 2.2 AA. If any part of the site is hard to use, contact us and we will help you directly and work to fix the issue.",
  aftercare:
    "Keep windows rolled up for 3–5 days while the film cures. A slight haze or small water pockets are normal during curing and fade as moisture evaporates. Wait 30 days before cleaning the inside of the glass, then use a soft cloth and an ammonia-free cleaner. Avoid sharp objects and abrasive pads on the film.",
};

export const FAQS: { category: string; question: string; answer: string }[] = [
  { category: "general", question: "How long does a window tint appointment take?", answer: "Most automotive appointments take 2 to 4 hours depending on the vehicle and the windows selected. Your quote shows an estimated duration before you book." },
  { category: "general", question: "Do I need to leave a deposit to book?", answer: "A deposit secures your installation time and is applied to your final invoice. The amount is shown before you pay." },
  { category: "films", question: "What is the difference between carbon and ceramic film?", answer: "Both are non-metallic, so they do not interfere with phone, GPS or radio signals. Ceramic films are designed to reject more infrared heat. Product-specific performance is listed only from verified manufacturer specification sheets." },
  { category: "films", question: "Does a darker shade mean better heat rejection?", answer: "Not necessarily. Visible light transmission (VLT) describes how much visible light passes through the film. Heat rejection depends on the film's construction, so a lighter ceramic film can outperform a darker basic film." },
  { category: "legal", question: "Is my chosen shade legal where I live?", answer: "Tint rules vary by state and by window. We will show verified guidance for your area when it is available. Vehicle owners are responsible for complying with local regulations, and some exemptions require documentation." },
  { category: "care", question: "Why does my new tint look hazy?", answer: "Light haze or small water pockets are normal while the film cures. They usually clear within a few days to a few weeks depending on temperature and sun exposure." },
  { category: "care", question: "When can I roll my windows down?", answer: "Please keep windows up for 3 to 5 days after installation so the film can bond to the glass." },
  { category: "residential", question: "Will window film work on my home's dual-pane windows?", answer: "Often, but compatibility depends on the glass type and the film. We review glass type and manufacturer guidance before recommending a film for insulated or Low-E glass." },
  { category: "commercial", question: "Can you work after business hours?", answer: "For commercial projects we can plan installations around your operating hours. Scheduling is confirmed in your proposal." },
  { category: "general", question: "Do you remove old tint?", answer: "Yes. Removal is quoted per window, and the rear windshield takes extra care around defroster lines." },
];

export function cmsPages() {
  n = 0;
  return [
    {
      slug: "home",
      title: "Home",
      kind: "system" as const,
      seoTitle: "TINT it | Window Tint for Cars, Homes & Businesses",
      seoDescription: "Instant window tint quotes, online booking and professional installation for automotive, residential and commercial glass.",
      sections: [
        s("hero", {
          eyebrow: "Automotive · Residential · Commercial",
          title: "Cooler cabins. Sharper lines. Zero guesswork.",
          subtitle: "Build your tint package, see your price instantly and book a bay online — all in a few minutes.",
          primaryCta: { label: "Get an instant quote", href: "/quote" },
          secondaryCta: { label: "Book online", href: "/book" },
          image: "/media/hero-car.jpg",
        }),
        s("serviceGrid", { eyebrow: "What we tint", title: "One shop for every kind of glass" }),
        s("filmCompare", { eyebrow: "Film technology", title: "Choose the film, not just the shade", body: "Darkness and heat rejection are different things. Compare film technologies side by side, then pick the shade you like." }),
        s("split", {
          eyebrow: "Why professional tint",
          title: "Comfort you feel on the first drive",
          body: "Quality film reduces glare, blocks most UV and helps keep interiors cooler. Professional installation means clean edges, careful prep and paperwork you can find later.",
          bullets: ["Reduced glare for safer, less tiring driving", "UV-blocking film helps protect skin and interiors", "Added privacy for you and your belongings", "Digital warranty certificate after every install"],
          image: "/media/install-detail.jpg",
        }),
        s("visualizerTeaser", { eyebrow: "Shade preview", title: "Preview the look before you commit", body: "Pick a body style and color, tap each window and slide through shades. Visualizations are approximations.", cta: { label: "Open the visualizer", href: "/visualizer" } }),
        s("packages", { eyebrow: "Packages", title: "Good, better, best", body: "Every package uses the same careful installation. The film is what changes." }),
        s("steps", {
          eyebrow: "How it works",
          title: "From quote to cool in four steps",
          items: [
            { title: "Build your quote", body: "Pick your vehicle, windows and film. Your price is calculated instantly." },
            { title: "Book your bay", body: "Choose a time that works and secure it with a deposit." },
            { title: "Drop off", body: "We inspect the vehicle with you, confirm the shade and get to work." },
            { title: "Drive away", body: "Pay the balance, get your digital warranty and aftercare tips." },
          ],
        }),
        s("gallery", { eyebrow: "Recent work", title: "Clean edges, every time", category: "" }),
        s("testimonials", { eyebrow: "Customer feedback", title: "What customers say" }),
        s("split", {
          eyebrow: "Warranty",
          title: "Coverage you can actually find",
          body: "Every installation gets a digital warranty certificate tied to your vehicle or property, the film installed and the date. Look it up anytime from your customer portal.",
          bullets: ["Certificate delivered by email after payment", "Secure QR link to your warranty record", "Submit a claim online with photos"],
          image: "/media/residential.jpg",
          reverse: true,
          cta: { label: "Warranty details", href: "/warranty" },
        }),
        s("faq", { eyebrow: "Questions", title: "Frequently asked", category: "" }),
        s("locations", { eyebrow: "Visit", title: "Locations & hours" }),
        s("cta", { title: "Ready when you are", body: "Get a price in under two minutes. No account required.", primaryCta: { label: "Start my quote", href: "/quote" }, secondaryCta: { label: "Call the shop", href: "tel:" } }),
      ],
    },
    servicePage("automotive-window-tint", "Automotive Window Tint", "Automotive window tint", "Professional film for cars, trucks and SUVs — priced instantly, installed carefully.", "/media/hero-car.jpg", [
      ["Full vehicle packages", "Sides and back glass in the film and shade you choose, with package savings built in."],
      ["Windshield options", "Full windshield film or a sun strip where permitted — we will review the rules for your area."],
      ["Roof glass", "Sunroofs and panoramic roofs for a cooler cabin."],
      ["Old tint removal", "Faded or bubbling film removed carefully, including around defroster lines."],
    ]),
    servicePage("ceramic-window-tint", "Ceramic Window Tint", "Ceramic window tint", "Non-metallic ceramic film engineered to target infrared heat while keeping visibility clear.", "/media/install-detail.jpg", [
      ["Designed for heat", "Ceramic constructions target infrared energy — the part of sunlight you feel as heat."],
      ["Signal friendly", "No metal layers, so phone, GPS and keyless entry work normally."],
      ["Any shade", "Choose a lighter shade without giving up heat performance."],
    ]),
    servicePage("carbon-window-tint", "Carbon Window Tint", "Carbon window tint", "A deep, matte finish with dependable color stability — the smart value choice.", "/media/hero-car.jpg", [
      ["Matte, factory look", "Carbon film gives a clean, non-reflective appearance."],
      ["Color stable", "Carbon particles resist the purple fade associated with dyed films."],
      ["Signal friendly", "No metal layers to interfere with electronics."],
    ]),
    servicePage("tint-removal", "Tint Removal", "Tint removal", "Old, purple or bubbling film removed cleanly so your glass is ready for new tint.", "/media/install-detail.jpg", [
      ["Careful on rear glass", "Steam and slow peeling help protect defroster lines."],
      ["Adhesive cleanup", "Residue is removed so new film bonds properly."],
      ["Quoted per window", "Add removal to any quote — pricing is shown up front."],
    ]),
    servicePage("windshield-tint", "Windshield Tint", "Windshield film & sun strips", "Clear heat-rejecting windshield film or a classic sun strip, installed where permitted.", "/media/hero-car.jpg", [
      ["Sun strips", "A visor strip across the top of the windshield cuts glare from low sun."],
      ["Full windshield film", "Light, clear films can reduce heat while preserving visibility, where regulations allow."],
      ["Rules first", "We will only recommend options that fit the guidance verified for your area."],
    ]),
    servicePage("residential-window-tint", "Residential Window Tint", "Residential window film", "Reduce glare, heat and fading in your home with professionally installed window film.", "/media/residential.jpg", [
      ["Solar control", "Films that reduce heat gain and glare through sunny windows."],
      ["Privacy & decorative", "Frosted and patterned films for bathrooms, entries and offices."],
      ["Safety & security", "Thicker films that help hold broken glass together."],
      ["Glass compatibility review", "We check glass type and manufacturer guidance before recommending a film."],
    ]),
    servicePage("commercial-window-tint", "Commercial Window Tint", "Commercial window film", "Office, storefront and multi-site projects measured, proposed and installed on your schedule.", "/media/commercial.jpg", [
      ["Room-by-room proposals", "Detailed measurements and multiple film options in one proposal."],
      ["After-hours installs", "Scheduling planned around your operations."],
      ["Anti-graffiti & security", "Protective films for high-traffic glass."],
      ["Change orders tracked", "Scope changes approved and documented before work proceeds."],
    ]),
    servicePage("paint-protection-film", "Paint Protection Film", "Paint protection film", "Clear film that helps protect paint from chips and abrasion.", "/media/install-detail.jpg", [["Impact zones", "Hood, bumper, mirrors and more."]], "draft"),
    servicePage("ceramic-coating", "Ceramic Coating", "Ceramic coating", "A protective coating for easier cleaning and gloss.", "/media/hero-car.jpg", [["Easier washing", "Contaminants release more easily."]], "draft"),
    {
      slug: "fleet-dealership",
      title: "Fleet & Dealership Services",
      kind: "service" as const,
      seoTitle: "Fleet & Dealership Window Tint | TINT it",
      seoDescription: "Account pricing, bulk scheduling, consolidated invoicing and a partner portal for dealerships and fleets.",
      sections: [
        s("hero", { eyebrow: "B2B accounts", title: "Tint for dealerships and fleets, run like a system", subtitle: "Negotiated pricing, a partner portal for vehicle requests and one statement at month end.", primaryCta: { label: "Request an account", href: "/contact?topic=fleet" }, secondaryCta: { label: "Partner login", href: "/partner/login" }, image: "/media/commercial.jpg" }),
        s("features", {
          title: "Built for volume",
          items: [
            { title: "Account pricing", body: "Contract rates applied automatically to every vehicle." },
            { title: "Partner portal", body: "Submit vehicles, upload lists, track status and download statements." },
            { title: "PO numbers", body: "Purchase order numbers captured on every job and invoice." },
            { title: "Consolidated billing", body: "Completed jobs roll into a single statement with your payment terms." },
          ],
        }),
        s("cta", { title: "Let’s set up your account", body: "Tell us about your volume and vehicles.", primaryCta: { label: "Contact us", href: "/contact?topic=fleet" } }),
      ],
    },
    {
      slug: "financing",
      title: "Financing",
      kind: "system" as const,
      status: "draft" as const,
      seoTitle: "Financing | TINT it",
      seoDescription: "Payment options for larger projects.",
      sections: [s("richText", { title: "Financing", body: "Publish this page only after a financing provider is configured. Describe the provider, eligibility and terms exactly as the provider supplies them." })],
    },
    {
      slug: "warranty",
      title: "Warranty",
      kind: "system" as const,
      seoTitle: "Window Tint Warranty | TINT it",
      seoDescription: "How digital warranty certificates and claims work.",
      sections: [
        s("hero", { eyebrow: "Warranty", title: "Your warranty, always one tap away", subtitle: "Every installation gets a digital certificate with the film, shade, coverage and install date.", primaryCta: { label: "Find my warranty", href: "/portal" }, image: "/media/install-detail.jpg" }),
        s("richText", { title: "How coverage works", body: POLICIES.warrantyPolicy }),
        s("steps", { title: "Making a claim", items: [{ title: "Sign in", body: "Open your customer portal or the QR link on your certificate." }, { title: "Describe the issue", body: "Add a short description and photos." }, { title: "We review", body: "We will review, schedule an inspection if needed and keep you updated." }] }),
      ],
    },
    {
      slug: "about",
      title: "About",
      kind: "system" as const,
      seoTitle: "About | TINT it",
      seoDescription: "Who we are and how we work.",
      sections: [
        s("hero", { eyebrow: "About", title: "Obsessed with clean edges", subtitle: "Replace this text with your story, team and service area. We do not publish history, credentials or affiliations until you add and verify them.", image: "/media/install-detail.jpg" }),
        s("features", {
          title: "How we work",
          items: [
            { title: "Transparent pricing", body: "Instant quotes from the same pricing rules our team uses." },
            { title: "Documented inspections", body: "Check-in and quality inspections recorded for every job." },
            { title: "Digital records", body: "Invoices, photos and warranties available in your portal." },
          ],
        }),
      ],
    },
    legal("privacy-policy", "Privacy Policy", POLICIES.privacyPolicy),
    legal("terms-of-service", "Terms of Service", POLICIES.termsOfService),
    legal("cancellation-refund-policy", "Cancellation & Refund Policy", `${POLICIES.cancellationPolicy}\n\n${POLICIES.refundPolicy}`),
    legal("accessibility", "Accessibility", POLICIES.accessibilityStatement),
  ];
}

function servicePage(slug: string, title: string, eyebrow: string, subtitle: string, image: string, features: [string, string][], status: "draft" | "published" = "published") {
  return {
    slug,
    title,
    kind: "service" as const,
    status,
    seoTitle: `${title} | TINT it`,
    seoDescription: subtitle,
    sections: [
      s("hero", { eyebrow, title, subtitle, primaryCta: { label: "Get an instant quote", href: "/quote" }, secondaryCta: { label: "Book online", href: "/book" }, image }),
      s("features", { title: `Why choose ${title.toLowerCase()}`, items: features.map(([t, b]) => ({ title: t, body: b })) }),
      s("filmCompare", { eyebrow: "Compare", title: "Film options" }),
      s("faq", { title: "Questions", category: "" }),
      s("cta", { title: "See your price now", body: "Instant pricing — no account needed.", primaryCta: { label: "Start my quote", href: "/quote" } }),
    ],
  };
}

function legal(slug: string, title: string, body: string) {
  return {
    slug,
    title,
    kind: "legal" as const,
    requiresLegalReview: true,
    seoTitle: `${title} | TINT it`,
    seoDescription: title,
    sections: [s("richText", { title, body, notice: DRAFT_LEGAL_NOTICE })],
  };
}

export const BLOG_POSTS = [
  {
    slug: "vlt-vs-heat-rejection",
    title: "VLT vs. heat rejection: why darker isn’t always cooler",
    excerpt: "Visible light transmission tells you how dark a film looks. It doesn’t tell you how much heat it blocks.",
    body: "## What VLT measures\n\nVisible light transmission (VLT) is the percentage of visible light that passes through the glass and film. A 20% film lets about a fifth of visible light through.\n\n## What heat rejection measures\n\nHeat comes largely from infrared and visible energy. Films are rated on metrics such as total solar energy rejected (TSER). Those numbers come from the manufacturer's specification sheet for each specific product.\n\n## The takeaway\n\nA lighter film built with ceramic technology can feel cooler than a darker basic film. Choose the technology first, then the look.",
  },
  {
    slug: "caring-for-new-tint",
    title: "Caring for new window tint in the first 30 days",
    excerpt: "A few simple habits help your film cure clear and last.",
    body: "## Keep the windows up\n\nGive the adhesive 3–5 days before rolling windows down.\n\n## Haze is normal\n\nSmall water pockets and haze fade as the film cures.\n\n## Clean gently\n\nAfter 30 days, use a soft microfiber cloth and an ammonia-free cleaner.",
  },
];
