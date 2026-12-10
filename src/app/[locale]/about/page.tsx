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
    path: "/about",
    title: t("aboutTitle"),
    description: t("aboutDescription"),
  });
}

export default async function AboutPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "pages.about" });
  const body = t.raw("body") as string[];

  return (
    <LegalPageShell
      eyebrow="ABOUT US"
      heading={t("heading")}
      lead={t("lead")}
    >
      {body.map((p, idx) => (
        <p key={idx}>{p}</p>
      ))}
    </LegalPageShell>
  );
}
