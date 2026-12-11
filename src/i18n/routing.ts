import { defineRouting } from "next-intl/routing";

export const LOCALES = [
  "en",
  "zh",
  "hi",
  "es",
  "fr",
  "ar",
  "bn",
  "pt",
  "ru",
  "id",
] as const;

export type AppLocale = (typeof LOCALES)[number];

export const LOCALE_LABELS: Record<
  AppLocale,
  { native: string; code: string; dir: "ltr" | "rtl" }
> = {
  en: { native: "English", code: "EN", dir: "ltr" },
  zh: { native: "中文", code: "ZH", dir: "ltr" },
  hi: { native: "हिन्दी", code: "HI", dir: "ltr" },
  es: { native: "Español", code: "ES", dir: "ltr" },
  fr: { native: "Français", code: "FR", dir: "ltr" },
  ar: { native: "العربية", code: "AR", dir: "rtl" },
  bn: { native: "বাংলা", code: "BN", dir: "ltr" },
  pt: { native: "Português", code: "PT", dir: "ltr" },
  ru: { native: "Русский", code: "RU", dir: "ltr" },
  id: { native: "Bahasa Indonesia", code: "ID", dir: "ltr" },
};

export const routing = defineRouting({
  locales: LOCALES,
  defaultLocale: "en",
  localePrefix: "always",
});
