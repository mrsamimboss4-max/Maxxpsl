import { defineRouting } from "next-intl/routing";

export const LOCALES = ["en", "hi", "es", "pt", "ar"] as const;
export type AppLocale = (typeof LOCALES)[number];

export const LOCALE_LABELS: Record<AppLocale, { native: string; code: string; dir: "ltr" | "rtl" }> = {
  en: { native: "English", code: "EN", dir: "ltr" },
  hi: { native: "हिन्दी", code: "HI", dir: "ltr" },
  es: { native: "Español", code: "ES", dir: "ltr" },
  pt: { native: "Português", code: "PT", dir: "ltr" },
  ar: { native: "العربية", code: "AR", dir: "rtl" },
};

export const routing = defineRouting({
  locales: LOCALES,
  defaultLocale: "en",
  localePrefix: "always",
});
