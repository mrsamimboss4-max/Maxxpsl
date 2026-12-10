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
    <div className="flex min-h-screen flex-col bg-[#09090b] text-zinc-50">
      <SiteHeader />
      <main
        id="main-content"
        className="flex flex-1 flex-col items-center justify-center px-6 py-20 text-center"
      >
        <p className="font-mono text-xs tracking-widest text-red-400 uppercase">
          {t("serverCode")}
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
          {t("serverTitle")}
        </h1>
        <p className="mt-3 max-w-md text-sm text-zinc-400">
          {t("serverDesc")}
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex h-11 items-center rounded-full bg-[#f5c451] px-6 text-sm font-semibold text-[#09090b] transition-colors hover:bg-[#e5b842] focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
          >
            {t("retry")}
          </button>
          <Link
            href="/"
            className="inline-flex h-11 items-center rounded-full border border-zinc-800 px-6 text-sm font-medium text-zinc-200 transition-colors hover:border-zinc-600 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
          >
            {tPages("backHome")}
          </Link>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
