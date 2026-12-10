"use client";

import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { Crown, Globe, LogOut, User } from "lucide-react";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { LOCALES, LOCALE_LABELS, type AppLocale } from "@/i18n/routing";

interface SiteHeaderProps {
  userEmail?: string | null;
  isPro?: boolean;
  onOpenAuth?: () => void;
  onSignOut?: () => void;
}

export function SiteHeader({
  userEmail,
  isPro = false,
  onOpenAuth,
  onSignOut,
}: SiteHeaderProps) {
  const t = useTranslations("nav");
  const locale = useLocale() as AppLocale;
  const pathname = usePathname();
  const router = useRouter();

  const handleLocaleChange = (nextLocale: string) => {
    router.replace(pathname || "/", { locale: nextLocale as AppLocale });
  };

  return (
    <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-[#09090b]/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link
          href="/"
          className="flex items-center gap-2.5 rounded-md focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
        >
          <Image
            src="/logo.svg"
            alt="Free PSL Ratings"
            width={28}
            height={28}
            priority
            className="h-7 w-7 shrink-0"
          />
          <span
            translate="no"
            className="text-sm font-semibold tracking-tight text-zinc-50 sm:text-base"
          >
            {t("brand")}
          </span>
        </Link>

        <nav
          aria-label="Primary"
          className="hidden items-center gap-5 text-sm text-zinc-400 md:flex"
        >
          <a
            href="#scanner"
            className="transition-colors hover:text-zinc-50 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
          >
            {t("scanner")}
          </a>
          <a
            href="#tier-list"
            className="transition-colors hover:text-zinc-50 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
          >
            {t("tierList")}
          </a>
          <a
            href="#psl-scale"
            className="transition-colors hover:text-zinc-50 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
          >
            {t("guide")}
          </a>
          <a
            href="#faq"
            className="transition-colors hover:text-zinc-50 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
          >
            {t("faq")}
          </a>
        </nav>

        <div className="flex items-center gap-2 sm:gap-3">
          <label className="sr-only" htmlFor="header-locale-select">
            {t("languageLabel")}
          </label>
          <div className="relative flex items-center">
            <Globe
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-zinc-400"
            />
            <select
              id="header-locale-select"
              aria-label={t("languageLabel")}
              value={locale}
              onChange={(e) => handleLocaleChange(e.target.value)}
              className="h-9 cursor-pointer appearance-none rounded-md border border-zinc-800 bg-[#111113] py-1 pr-7 pl-8 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
            >
              {LOCALES.map((loc) => (
                <option key={loc} value={loc}>
                  {LOCALE_LABELS[loc].native}
                </option>
              ))}
            </select>
          </div>

          {isPro ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#f5c451]/40 bg-[#f5c451]/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-[#f5c451]">
              <Crown aria-hidden="true" className="h-3 w-3" />
              {t("proBadge")}
            </span>
          ) : null}

          {userEmail ? (
            <div className="flex items-center gap-2">
              <span className="hidden max-w-[140px] truncate text-xs text-zinc-400 sm:inline">
                {userEmail}
              </span>
              {onSignOut ? (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md border border-zinc-800 bg-[#111113] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:text-white focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
                >
                  <LogOut aria-hidden="true" className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t("signOut")}</span>
                </button>
              ) : null}
            </div>
          ) : onOpenAuth ? (
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-zinc-800 bg-[#111113] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:text-white focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
            >
              <User aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{t("signIn")}</span>
            </button>
          ) : null}
        </div>
      </div>
    </header>
  );
}
