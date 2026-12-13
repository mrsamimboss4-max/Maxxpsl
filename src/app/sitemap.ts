import type { MetadataRoute } from "next";
import { LOCALES } from "@/i18n/routing";
import { getLocalizedUrl } from "@/lib/seo";

const PUBLIC_PATHS = [
  { path: "", changeFrequency: "daily" as const, priority: 1.0 },
  { path: "/about", changeFrequency: "monthly" as const, priority: 0.7 },
  { path: "/privacy", changeFrequency: "monthly" as const, priority: 0.6 },
  { path: "/terms", changeFrequency: "monthly" as const, priority: 0.6 },
  { path: "/refund-policy", changeFrequency: "monthly" as const, priority: 0.6 },
  { path: "/contact", changeFrequency: "monthly" as const, priority: 0.6 },
  { path: "/data-deletion", changeFrequency: "monthly" as const, priority: 0.5 },
];

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();
  const entries: MetadataRoute.Sitemap = [];

  for (const item of PUBLIC_PATHS) {
    const languages: Record<string, string> = {};
    for (const loc of LOCALES) {
      languages[loc] = getLocalizedUrl(loc, item.path);
    }
    languages["x-default"] = getLocalizedUrl("en", item.path);

    for (const locale of LOCALES) {
      entries.push({
        url: getLocalizedUrl(locale, item.path),
        lastModified,
        changeFrequency: item.changeFrequency,
        priority: item.priority,
        alternates: {
          languages,
        },
      });
    }
  }

  return entries;
}
