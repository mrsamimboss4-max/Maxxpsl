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
    path: "/refund-policy",
    title: t("refundTitle"),
    description: t("refundDescription"),
  });
}

export default async function RefundPolicyPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "pages.refund" });
  const body = t.raw("body") as string[];

  return (
    <LegalPageShell
      eyebrow={t("eyebrow")}
      heading={t("heading")}
      lead={t("lead")}
    >
      {body.map((p, idx) => {
        const email = "blackrose.devs@gmail.com";
        if (!p.includes(email)) {
          return <p key={idx}>{p}</p>;
        }
        const [before, after] = p.split(email);
        return (
          <p key={idx}>
            {before}
            <a
              href={`mailto:${email}`}
              className="font-mono font-medium text-[#8B670B] underline underline-offset-4 hover:text-[#6e5107] dark:text-[#D4AF37] dark:hover:text-[#E5C158]"
            >
              {email}
            </a>
            {after}
          </p>
        );
      })}
    </LegalPageShell>
  );
}
