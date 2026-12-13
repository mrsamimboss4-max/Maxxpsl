import type { Metadata } from "next";
import { headers } from "next/headers";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PslScannerClient } from "@/components/PslScannerClient";
import { SeoAndFaqSection } from "@/components/SeoAndFaqSection";
import type { AppLocale } from "@/i18n/routing";
import type { BillingCurrency } from "@/lib/plans";
import { buildLocalizedMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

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
    path: "",
    title: t("homeTitle"),
    description: t("homeDescription"),
    keywords: [
      "free psl rating",
      "psl face rating",
      "looksmaxxing ai",
      "psl tier list",
      "0-10 face rating",
      "canthal tilt calculator",
      "facial harmony analyzer",
    ],
  });
}

export default async function HomePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ mog?: string }>;
}) {
  const { locale } = await params;
  const sp = await searchParams;
  setRequestLocale(locale);

  const challengeScore =
    sp?.mog && /^(10(\.0+)?|[0-9](\.\d{1,2})?)$/.test(sp.mog) ? sp.mog : null;

  const reqHeaders = await headers();
  const vercelCountry =
    reqHeaders.get("x-vercel-ip-country")?.trim().toUpperCase() || null;
  const serverCurrency: BillingCurrency | null =
    process.env.RAZORPAY_FORCE_INR === "true"
      ? "INR"
      : vercelCountry
        ? vercelCountry === "IN"
          ? "INR"
          : "USD"
        : null;

  return (
    <PslScannerClient
      challengeScore={challengeScore}
      serverCurrency={serverCurrency}
      seoAndFaqSlot={<SeoAndFaqSection />}
    />
  );
}
