import type { MetadataRoute } from "next";

const pages = [
  "",
  "/automotive",
  "/residential",
  "/commercial",
  "/ceramic",
  "/packages",
  "/windshield",
  "/about",
  "/gallery",
  "/reviews",
  "/faq",
  "/financing",
  "/contact",
  "/quote",
  "/booking",
];

export default function sitemap(): MetadataRoute.Sitemap {
  const base = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  return pages.map((path) => ({
    url: `${base}${path || "/"}`,
    changeFrequency: "weekly",
    priority: path === "" ? 1 : 0.7,
  }));
}
