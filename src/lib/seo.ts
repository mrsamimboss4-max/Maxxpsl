import type { Metadata } from "next";
import { LOCALES, type AppLocale } from "@/i18n/routing";

export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || "https://freepslrating.com"
).replace(/\/$/, "");

export function getLocalizedUrl(locale: AppLocale, path = ""): string {
  const cleanPath = path ? (path.startsWith("/") ? path : `/${path}`) : "";
  return `${SITE_URL}/${locale}${cleanPath}`;
}

export function buildLocalizedMetadata({
  locale,
  path = "",
  title,
  description,
  keywords,
  noIndex = false,
}: {
  locale: AppLocale;
  path?: string;
  title: string;
  description: string;
  keywords?: string[];
  noIndex?: boolean;
}): Metadata {
  const canonical = getLocalizedUrl(locale, path);
  const languages: Record<string, string> = {};

  for (const loc of LOCALES) {
    languages[loc] = getLocalizedUrl(loc, path);
  }
  languages["x-default"] = getLocalizedUrl("en", path);

  return {
    title,
    description,
    keywords,
    metadataBase: new URL(SITE_URL),
    alternates: {
      canonical,
      languages,
    },
    robots: noIndex
      ? { index: false, follow: false }
      : {
          index: true,
          follow: true,
          googleBot: {
            index: true,
            follow: true,
            "max-video-preview": -1,
            "max-image-preview": "large",
            "max-snippet": -1,
          },
        },
    openGraph: {
      type: "website",
      url: canonical,
      title,
      description,
      siteName: "Free PSL Ratings",
      locale,
      images: [
        {
          url: `${SITE_URL}/web-app-manifest-512x512.png`,
          width: 512,
          height: 512,
          alt: "Free PSL Ratings — AI Face Rating & Looksmaxxing Analysis",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [`${SITE_URL}/web-app-manifest-512x512.png`],
    },
  };
}
