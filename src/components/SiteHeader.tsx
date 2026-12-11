"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, ChevronDown, Crown, Globe, LogOut, User } from "lucide-react";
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

  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!langMenuOpen) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setLangMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setLangMenuOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [langMenuOpen]);

  const handleLocaleChange = (nextLocale: AppLocale) => {
    setLangMenuOpen(false);
    if (nextLocale !== locale) {
      router.replace(pathname || "/", { locale: nextLocale });
    }
  };

  const currentMeta = LOCALE_LABELS[locale] ?? LOCALE_LABELS.en;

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
          {/* Custom dark-mode language dropdown (prevents white OS select popup on mobile) */}
          <div ref={dropdownRef} className="relative">
            <button
              ref={triggerRef}
              type="button"
              aria-label={t("languageLabel")}
              aria-haspopup="listbox"
              aria-expanded={langMenuOpen}
              onClick={() => setLangMenuOpen((open) => !open)}
              className="inline-flex h-9 items-center gap-2 rounded-md border border-zinc-800 bg-[#111113] px-2.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:text-white focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none sm:px-3"
            >
              <Globe aria-hidden="true" className="h-3.5 w-3.5 text-[#f5c451]" />
              <span translate="no" className="hidden sm:inline">
                {currentMeta.native}
              </span>
              <span translate="no" className="font-mono text-[11px] sm:hidden">
                {currentMeta.code}
              </span>
              <ChevronDown
                aria-hidden="true"
                className={`h-3.5 w-3.5 text-zinc-400 transition-transform duration-150 ${
                  langMenuOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {langMenuOpen ? (
              <div
                role="listbox"
                aria-label={t("languageLabel")}
                className="absolute end-0 z-50 mt-2 max-h-80 w-52 overflow-y-auto overscroll-contain rounded-xl border border-zinc-800 bg-[#111113] p-1.5 shadow-2xl ring-1 ring-black/60"
              >
                {LOCALES.map((loc) => {
                  const meta = LOCALE_LABELS[loc];
                  const isSelected = loc === locale;
                  return (
                    <button
                      key={loc}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => handleLocaleChange(loc)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-start text-xs transition-colors focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none ${
                        isSelected
                          ? "bg-[#f5c451]/15 font-semibold text-[#f5c451]"
                          : "text-zinc-200 hover:bg-zinc-800/80 hover:text-white"
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          translate="no"
                          className="w-6 shrink-0 font-mono text-[10px] text-zinc-500 uppercase"
                        >
                          {meta.code}
                        </span>
                        <span translate="no" className="truncate">
                          {meta.native}
                        </span>
                      </span>
                      {isSelected ? (
                        <Check
                          aria-hidden="true"
                          className="h-3.5 w-3.5 shrink-0 text-[#f5c451]"
                        />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : null}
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
