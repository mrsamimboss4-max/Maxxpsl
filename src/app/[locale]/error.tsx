"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

export default function LocaleError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("pages.errors");
  const tPages = useTranslations("pages");

  return (
    <div className="flex min-h-screen flex-col bg-[#f8fafc] text-zinc-950 transition-colors dark:bg-[#09090b] dark:text-zinc-50">
      <SiteHeader />
      <main
        id="main-content"
        className="flex flex-1 flex-col items-center justify-center px-6 py-20 text-center"
      >
        <p className="font-mono text-xs tracking-widest text-red-600 uppercase dark:text-red-400">
          {t("serverCode")}
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
          {t("serverTitle")}
        </h1>
        <p className="mt-3 max-w-md text-sm text-zinc-600 dark:text-zinc-400">
          {t("serverDesc")}
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex h-11 items-center rounded-full bg-[#D4AF37] px-6 text-sm font-semibold text-[#09090b] transition-colors hover:bg-[#E5C158] focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none"
          >
            {t("retry")}
          </button>
          <Link
            href="/"
            className="inline-flex h-11 items-center rounded-full border border-zinc-300 px-6 text-sm font-medium text-zinc-800 transition-colors hover:border-zinc-500 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-zinc-800 dark:text-zinc-200 dark:hover:border-zinc-600"
          >
            {tPages("backHome")}
          </Link>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
