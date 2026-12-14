import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PslScannerClient } from "@/components/PslScannerClient";
import { SeoAndFaqSection } from "@/components/SeoAndFaqSection";
import type { AppLocale } from "@/i18n/routing";
import { getMogChallengeById } from "@/lib/challenges";
import type { BillingCurrency } from "@/lib/plans";
import { SITE_URL, buildLocalizedMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}): Promise<Metadata> {
  const { locale, id } = await params;
  const typedLocale = locale as AppLocale;
  const challenge = await getMogChallengeById(id);
  const t = await getTranslations({ locale: typedLocale, namespace: "challenge" });

  if (!challenge) {
    return buildLocalizedMetadata({
      locale: typedLocale,
      path: `/c/${id}`,
      title: "Free PSL Ratings — Mog Me Challenge",
      description:
        "Scan your face in seconds to see if you mog this challenger on Free PSL Ratings.",
      noIndex: true,
    });
  }

  const scoreStr = challenge.score10.toFixed(1);
  const title = t("ogTitle", {
    name: challenge.challengerName,
    score: scoreStr,
    tier: challenge.tierLabel,
  });
  const description = t("ogDescription", {
    name: challenge.challengerName,
    score: scoreStr,
    tier: challenge.tierLabel,
  });
  const ogImageUrl = `${SITE_URL}/${typedLocale}/c/${encodeURIComponent(id)}/opengraph-image`;

  const base = buildLocalizedMetadata({
    locale: typedLocale,
    path: `/c/${id}`,
    title,
    description,
    noIndex: true,
  });

  return {
    ...base,
    openGraph: {
      ...base.openGraph,
      title,
      description,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImageUrl],
    },
  };
}

export default async function MogChallengePage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);

  const challenge = await getMogChallengeById(id);
  if (!challenge) {
    notFound();
  }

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
      activeChallenge={challenge}
      serverCurrency={serverCurrency}
      seoAndFaqSlot={<SeoAndFaqSection />}
    />
  );
}
