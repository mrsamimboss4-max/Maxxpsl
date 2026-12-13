import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ContactSupportForm } from "@/components/ContactSupportForm";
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
      <ContactSupportForm
        emailLabel={t("emailLabel")}
        responseTime={t("responseTime")}
        note={t("note")}
      />
    </LegalPageShell>
  );
}
