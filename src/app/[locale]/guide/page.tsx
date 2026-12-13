import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { GuideWorkspace } from "@/components/GuideWorkspace";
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
    path: "/guide",
    title: t("guideTitle"),
    description: t("guideDescription"),
  });
}

export default async function GuidePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ scanId?: string }>;
}) {
  const { locale } = await params;
  const { scanId } = await searchParams;
  setRequestLocale(locale);

  return <GuideWorkspace initialScanId={scanId || null} />;
}
