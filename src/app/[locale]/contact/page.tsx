import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { LegalPageShell } from "@/components/LegalPageShell";
import type { AppLocale } from "@/i18n/routing";
import { buildLocalizedMetadata } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const typedLocale = locale as AppLocale;
  const t = await getTranslations({ locale: typedLocale, namespace: "meta" });

  return buildLocalizedMetadata({
    locale: typedLocale,
    path: "/contact",
    title: t("contactTitle"),
    description: t("contactDescription"),
  });
}

export default async function ContactPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "pages.contact" });

  return (
    <LegalPageShell
      eyebrow="CONTACT US"
      heading={t("heading")}
      lead={t("lead")}
    >
      <div>
        <p className="font-mono text-xs text-zinc-500 uppercase dark:text-zinc-400">
          {t("emailLabel")}
        </p>
        <a
          href={`mailto:${t("emailValue")}`}
          className="mt-1 inline-block font-mono text-base font-semibold text-[#9E7812] hover:underline dark:text-[#f5c451]"
        >
          {t("emailValue")}
        </a>
      </div>
      <p>{t("responseTime")}</p>
      <p className="text-zinc-600 dark:text-zinc-400">{t("note")}</p>
    </LegalPageShell>
  );
}
