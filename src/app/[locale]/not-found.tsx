import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

export default function LocaleNotFound() {
  const t = useTranslations("pages.errors");
  const tPages = useTranslations("pages");

  return (
    <div className="flex min-h-screen flex-col bg-[#09090b] text-zinc-50">
      <SiteHeader />
      <main
        id="main-content"
        className="flex flex-1 flex-col items-center justify-center px-6 py-20 text-center"
      >
        <p className="font-mono text-xs tracking-widest text-[#f5c451] uppercase">
          {t("notFoundCode")}
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
          {t("notFoundTitle")}
        </h1>
        <p className="mt-3 max-w-md text-sm text-zinc-400">
          {t("notFoundDesc")}
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex h-11 items-center rounded-full bg-[#fafafa] px-6 text-sm font-medium text-[#09090b] transition-colors hover:bg-zinc-200 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
        >
          {tPages("backHome")}
        </Link>
      </main>
      <SiteFooter />
    </div>
  );
}
