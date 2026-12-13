import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

export default function LocaleNotFound() {
  const t = useTranslations("pages.errors");
  const tPages = useTranslations("pages");

  return (
    <div className="flex min-h-screen flex-col bg-[#f8fafc] text-zinc-950 transition-colors dark:bg-[#09090b] dark:text-zinc-50">
      <SiteHeader />
      <main
        id="main-content"
        className="flex flex-1 flex-col items-center justify-center px-6 py-20 text-center"
      >
        <p className="font-mono text-xs tracking-widest text-[#9E7812] uppercase dark:text-[#f5c451]">
          {t("notFoundCode")}
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
          {t("notFoundTitle")}
        </h1>
        <p className="mt-3 max-w-md text-sm text-zinc-600 dark:text-zinc-400">
          {t("notFoundDesc")}
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex h-11 items-center rounded-full bg-zinc-900 px-6 text-sm font-medium text-white transition-colors hover:bg-zinc-800 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:bg-[#fafafa] dark:text-[#09090b] dark:hover:bg-zinc-200"
        >
          {tPages("backHome")}
        </Link>
      </main>
      <SiteFooter />
    </div>
  );
}
