import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DataDeletionForm } from "@/components/DataDeletionForm";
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
    path: "/data-deletion",
    title: t("deletionTitle"),
    description: t("deletionDescription"),
  });
}

export default async function DataDeletionPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "pages.deletion" });

  return (
    <LegalPageShell
      eyebrow="DATA DELETION"
      heading={t("heading")}
      lead={t("lead")}
    >
      <DataDeletionForm />
    </LegalPageShell>
  );
}
