"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import {
  Check,
  ChevronDown,
  Crown,
  FileText,
  GitCompare,
  Globe,
  Info,
  LogIn,
  LogOut,
  Mail,
  Moon,
  MoreVertical,
  Shield,
  Sun,
  User,
} from "lucide-react";
import { AuthModal } from "@/components/AuthModal";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { LOCALES, LOCALE_LABELS, type AppLocale } from "@/i18n/routing";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

interface SiteHeaderProps {
  userEmail?: string | null;
  userName?: string | null;
  userAvatarUrl?: string | null;
  isPro?: boolean;
  isLifetimePro?: boolean;
  isTrialActive?: boolean;
  proPlan?: string | null;
  onOpenAuth?: () => void;
  onSignOut?: () => void;
}

const THEME_STORAGE_KEY = "freepsl_theme_v1";

export function SiteHeader({
  userEmail,
  userName,
  userAvatarUrl,
  isPro,
  isLifetimePro,
  isTrialActive,
  proPlan,
  onOpenAuth,
  onSignOut,
}: SiteHeaderProps) {
  const t = useTranslations("nav");
  const locale = useLocale() as AppLocale;
  const pathname = usePathname();
  const router = useRouter();

  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [moreMenuPos, setMoreMenuPos] = useState<{
    top: number;
    left?: number;
    right?: number;
  } | null>(null);
  const [localAuthOpen, setLocalAuthOpen] = useState(false);
  const [isDark, setIsDark] = useState(true);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [hydratedAccount, setHydratedAccount] = useState<{
    email: string | null;
    fullName: string | null;
    avatarUrl: string | null;
    isPro: boolean;
    isLifetimePro: boolean;
    isTrialActive: boolean;
    trialExpiresAt: string | null;
    proPlan: string | null;
  } | null>(null);

  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const moreTriggerRef = useRef<HTMLButtonElement | null>(null);
  const moreMenuPanelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof document === "undefined") return;
    setIsDark(document.documentElement.classList.contains("dark"));
  }, []);

  // Hydrate account info on non-home pages where parent does not pass props
  useEffect(() => {
    if (userEmail !== undefined) return;
    let active = true;
    fetch("/api/scans", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            user?: {
              email?: string | null;
              fullName?: string | null;
              avatarUrl?: string | null;
            } | null;
            isPro?: boolean;
            isLifetimePro?: boolean;
            isTrialActive?: boolean;
            trialExpiresAt?: string | null;
            proPlan?: string | null;
          } | null
        ) => {
          if (!active || !data) return;
          setHydratedAccount({
            email: data.user?.email ?? null,
            fullName: data.user?.fullName ?? null,
            avatarUrl: data.user?.avatarUrl ?? null,
            isPro: Boolean(data.isPro),
            isLifetimePro: Boolean(data.isLifetimePro),
            isTrialActive: Boolean(data.isTrialActive),
            trialExpiresAt: data.trialExpiresAt ?? null,
            proPlan: data.proPlan ?? null,
          });
        }
      )
      .catch(() => { });
    return () => {
      active = false;
    };
  }, [userEmail]);

  useEffect(() => {
    const exp = hydratedAccount?.trialExpiresAt;
    if (!hydratedAccount?.isTrialActive || !exp) return;
    const msLeft = new Date(exp).getTime() - Date.now();
    if (!Number.isFinite(msLeft) || msLeft <= 0) {
      setHydratedAccount((prev) =>
        prev ? { ...prev, isTrialActive: false } : prev
      );
      return;
    }
    const timer = window.setTimeout(() => {
      setHydratedAccount((prev) =>
        prev ? { ...prev, isTrialActive: false } : prev
      );
    }, Math.min(msLeft + 150, 2_147_000_000));
    return () => window.clearTimeout(timer);
  }, [hydratedAccount?.isTrialActive, hydratedAccount?.trialExpiresAt]);

  const effectiveEmail =
    userEmail !== undefined ? userEmail : (hydratedAccount?.email ?? null);
  const effectiveName =
    userName !== undefined ? userName : (hydratedAccount?.fullName ?? null);
  const effectiveAvatar =
    userAvatarUrl !== undefined
      ? userAvatarUrl
      : (hydratedAccount?.avatarUrl ?? null);
  const effectivePro =
    isPro !== undefined ? isPro : Boolean(hydratedAccount?.isPro);
  const effectivePlan =
    proPlan !== undefined ? proPlan : (hydratedAccount?.proPlan ?? null);
  const effectiveLifetimePro =
    isLifetimePro !== undefined
      ? isLifetimePro
      : Boolean(hydratedAccount?.isLifetimePro) ||
        (effectivePro && effectivePlan === "pro_lifetime");
  const effectiveTrialActive =
    isTrialActive !== undefined
      ? isTrialActive
      : Boolean(hydratedAccount?.isTrialActive);

  const planShortLabel =
    effectivePlan === "pro_1m"
      ? t("planShort1m")
      : effectivePlan === "pro_1y"
        ? t("planShort1y")
        : effectivePlan === "pro_lifetime"
          ? t("planShortLifetime")
          : null;

  useEffect(() => {
    setAvatarFailed(false);
  }, [effectiveAvatar]);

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

  const updateMoreMenuPosition = useCallback(() => {
    const trigger = moreTriggerRef.current;
    if (!trigger || typeof window === "undefined") return;
    const rect = trigger.getBoundingClientRect();
    const isRtl = document.documentElement.dir === "rtl";
    const top = Math.max(8, Math.min(rect.bottom + 8, window.innerHeight - 80));
    if (isRtl) {
      setMoreMenuPos({
        top,
        left: Math.max(8, rect.left),
      });
    } else {
      setMoreMenuPos({
        top,
        right: Math.max(8, window.innerWidth - rect.right),
      });
    }
  }, []);

  useEffect(() => {
    if (!moreMenuOpen) return;

    updateMoreMenuPosition();

    const handlePointerDown = (event: PointerEvent | MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (
        !target ||
        moreTriggerRef.current?.contains(target) ||
        moreMenuRef.current?.contains(target) ||
        moreMenuPanelRef.current?.contains(target)
      ) {
        return;
      }
      setMoreMenuOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMoreMenuOpen(false);
        moreTriggerRef.current?.focus();
      }
    };

    window.addEventListener("resize", updateMoreMenuPosition, { passive: true });
    window.addEventListener("scroll", updateMoreMenuPosition, { passive: true });
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("resize", updateMoreMenuPosition);
      window.removeEventListener("scroll", updateMoreMenuPosition);
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [moreMenuOpen, updateMoreMenuPosition]);

  const handleToggleTheme = () => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    const root = document.documentElement;
    if (nextDark) {
      root.classList.add("dark");
      root.classList.remove("light");
      root.style.colorScheme = "dark";
    } else {
      root.classList.remove("dark");
      root.classList.add("light");
      root.style.colorScheme = "light";
    }
    try {
      window.localStorage.setItem(
        THEME_STORAGE_KEY,
        nextDark ? "dark" : "light"
      );
    } catch {
      // Ignore storage errors
    }
  };

  const handleLocaleChange = (nextLocale: AppLocale) => {
    setLangMenuOpen(false);
    if (nextLocale !== locale) {
      router.replace(pathname || "/", { locale: nextLocale });
    }
  };

  const handleEffectiveSignOut = async () => {
    if (onSignOut) {
      onSignOut();
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
    setHydratedAccount({
      email: null,
      fullName: null,
      avatarUrl: null,
      isPro: false,
      isLifetimePro: false,
      isTrialActive: false,
      trialExpiresAt: null,
      proPlan: null,
    });
  };

  const currentMeta = LOCALE_LABELS[locale] ?? LOCALE_LABELS.en;
  const displayName =
    effectiveName?.trim() ||
    (effectiveEmail ? effectiveEmail.split("@")[0] : null);
  const avatarInitial = displayName ? displayName.charAt(0).toUpperCase() : "U";

  const hasCompareAccess = effectivePro || effectiveTrialActive;

  const scrollToProPlans = () => {
    (
      document.getElementById("pro-plan-cards") ??
      document.getElementById("pro-plans")
    )?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <>
      <header className="sticky top-0 z-50 border-b border-zinc-200/90 bg-white/85 backdrop-blur-md transition-colors dark:border-zinc-800/80 dark:bg-[#09090b]/85">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-1 px-2 sm:gap-2.5 sm:px-6">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-1.5 rounded-md focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none sm:gap-2.5"
        >
          <span className="inline-flex shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#0B0C10] p-1 shadow-xs">
            <Image
              src="/logo.png"
              alt="FPR — Free PSL Ratings"
              width={28}
              height={28}
              priority
              className="h-6 w-6 rounded-lg object-contain sm:h-7 sm:w-7"
            />
          </span>
          <span
            translate="no"
            className="font-mono text-xs font-bold tracking-tight whitespace-nowrap text-zinc-950 sm:hidden dark:text-zinc-50"
          >
            FPR
          </span>
          <span
            translate="no"
            className="hidden whitespace-nowrap text-sm font-semibold tracking-tight text-zinc-950 sm:inline sm:text-base dark:text-zinc-50"
          >
            {t("brand")}
          </span>
        </Link>

        <nav
          aria-label="Primary"
          className="hidden items-center gap-5 text-sm text-zinc-600 lg:flex dark:text-zinc-400"
        >
          <a
            href={pathname === "/" ? "#scanner" : `/${locale}#scanner`}
            className="transition-colors hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:hover:text-zinc-50"
          >
            {t("scanner")}
          </a>
          <a
            href={pathname === "/" ? "#tier-list" : `/${locale}#tier-list`}
            className="transition-colors hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:hover:text-zinc-50"
          >
            {t("tierList")}
          </a>
          <a
            href={pathname === "/" ? "#psl-scale" : `/${locale}#psl-scale`}
            className="transition-colors hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:hover:text-zinc-50"
          >
            {t("guide")}
          </a>
          <a
            href={pathname === "/" ? "#faq" : `/${locale}#faq`}
            className="transition-colors hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:hover:text-zinc-50"
          >
            {t("faq")}
          </a>
        </nav>

        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          {/* Plan / Upsell Pill: hidden for Lifetime Pro, "Upgrade" for Trial / non-Lifetime Paid, "FPR+" for Free / Guest */}
          {effectiveLifetimePro
            ? null
            : (() => {
                const isUpgradeState = effectivePro || effectiveTrialActive;
                const pillClass = isUpgradeState
                  ? "inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-[#F6D365]/80 bg-gradient-to-r from-[#F6D365] via-[#D4AF37] to-[#AA7C11] px-2 font-mono text-[10px] font-bold tracking-wide text-[#0A0B0E] shadow-[0_0_16px_-4px_rgba(212,175,55,0.55)] transition-opacity hover:opacity-95 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none sm:h-9 sm:px-3 sm:text-[11px]"
                  : "inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-[#D4AF37]/55 bg-[#D4AF37]/10 px-2 font-mono text-[10px] font-bold tracking-wide text-[#8B670B] transition-colors hover:border-[#D4AF37] hover:bg-[#D4AF37]/20 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none sm:h-9 sm:px-3 sm:text-[11px] dark:border-[#D4AF37]/50 dark:text-[#D4AF37]";
                const label = isUpgradeState ? t("upgrade") : "FPR+";
                const content = (
                  <>
                    <Crown aria-hidden="true" className="h-3 w-3 shrink-0" />
                    <span translate={isUpgradeState ? undefined : "no"}>
                      {label}
                    </span>
                  </>
                );
                if (pathname === "/") {
                  return (
                    <button
                      type="button"
                      onClick={() =>
                        (
                          document.getElementById("pro-plan-cards") ??
                          document.getElementById("pro-plans")
                        )?.scrollIntoView({ behavior: "smooth", block: "start" })
                      }
                      aria-label={label}
                      className={pillClass}
                    >
                      {content}
                    </button>
                  );
                }
                return (
                  <a
                    href={`/${locale}#pro-plan-cards`}
                    aria-label={label}
                    className={pillClass}
                  >
                    {content}
                  </a>
                );
              })()}

          {/* Theme Switcher */}
          <button
            type="button"
            onClick={handleToggleTheme}
            aria-label={isDark ? t("switchToLight") : t("switchToDark")}
            title={isDark ? t("switchToLight") : t("switchToDark")}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-zinc-200 bg-zinc-100 text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-200 hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none sm:h-9 sm:w-9 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-300 dark:hover:border-zinc-600 dark:hover:bg-zinc-900 dark:hover:text-[#D4AF37]"
          >
            {isDark ? (
              <Sun aria-hidden="true" className="h-4 w-4 text-[#D4AF37]" />
            ) : (
              <Moon aria-hidden="true" className="h-4 w-4 text-zinc-700" />
            )}
          </button>

          {/* Custom Theme-Aware Language Dropdown */}
          <div ref={dropdownRef} className="relative shrink-0">
            <button
              ref={triggerRef}
              type="button"
              aria-label={t("languageLabel")}
              aria-haspopup="listbox"
              aria-expanded={langMenuOpen}
              onClick={() => {
                setMoreMenuOpen(false);
                setLangMenuOpen((open) => !open);
              }}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-zinc-200 bg-zinc-100 px-1.5 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-300 hover:bg-zinc-200 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none sm:h-9 sm:gap-2 sm:px-3 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-200 dark:hover:border-zinc-600 dark:hover:text-white"
            >
              <Globe
                aria-hidden="true"
                className="h-3.5 w-3.5 text-[#9E7812] dark:text-[#D4AF37]"
              />
              <span translate="no" className="hidden sm:inline">
                {currentMeta.native}
              </span>
              <span translate="no" className="font-mono text-[11px] sm:hidden">
                {currentMeta.code}
              </span>
              <ChevronDown
                aria-hidden="true"
                className={`h-3.5 w-3.5 text-zinc-500 transition-transform duration-150 dark:text-zinc-400 ${langMenuOpen ? "rotate-180" : ""
                  }`}
              />
            </button>

            {langMenuOpen ? (
              <div
                role="listbox"
                aria-label={t("languageLabel")}
                className="absolute end-0 z-50 mt-2 max-h-80 w-52 overflow-y-auto overscroll-contain rounded-xl border border-zinc-200 bg-white p-1.5 shadow-2xl ring-1 ring-black/10 dark:border-zinc-800 dark:bg-[#111113] dark:ring-black/60"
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
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-start text-xs transition-colors focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none ${isSelected
                        ? "bg-[#D4AF37]/15 font-semibold text-[#8B670B] dark:text-[#D4AF37]"
                        : "text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800/80 dark:hover:text-white"
                        }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          translate="no"
                          className="w-6 shrink-0 font-mono text-[10px] text-zinc-400 uppercase dark:text-zinc-500"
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
                          className="h-3.5 w-3.5 shrink-0 text-[#9E7812] dark:text-[#D4AF37]"
                        />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          {effectiveEmail ? (
            <div className="flex shrink-0 items-center gap-1 rounded-full border border-zinc-200 bg-zinc-100 py-0.5 ps-1 pe-1.5 shadow-xs sm:gap-1.5 sm:py-1 sm:ps-1.5 sm:pe-2 dark:border-zinc-800 dark:bg-[#111113]">
              {effectiveAvatar && !avatarFailed ? (
                <img
                  src={effectiveAvatar}
                  alt={displayName || "Profile"}
                  width={26}
                  height={26}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="h-6.5 w-6.5 shrink-0 rounded-full object-cover ring-1 ring-[#D4AF37]/50"
                />
              ) : (
                <span className="flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded-full bg-[#D4AF37]/20 font-mono text-xs font-bold text-[#8B670B] ring-1 ring-[#D4AF37]/40 dark:text-[#D4AF37]">
                  {avatarInitial}
                </span>
              )}

              <span className="hidden max-w-[110px] truncate text-xs font-medium text-zinc-900 sm:inline dark:text-zinc-100">
                {displayName}
              </span>

              <button
                type="button"
                onClick={handleEffectiveSignOut}
                aria-label={t("signOut")}
                title={t("signOut")}
                className="inline-flex h-6 w-6 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-zinc-200 hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
              >
                <LogOut aria-hidden="true" className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : onOpenAuth ? (
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-100 px-2 text-[11px] font-medium text-zinc-800 transition-colors hover:border-zinc-300 hover:bg-zinc-200 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none sm:h-9 sm:px-3 sm:text-xs dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-200 dark:hover:border-zinc-600 dark:hover:text-white"
            >
              <User aria-hidden="true" className="hidden h-3.5 w-3.5 sm:inline" />
              <span>{t("signIn")}</span>
            </button>
          ) : null}

          {/* Compact 3-Dots Dropdown Menu */}
          <div ref={moreMenuRef} className="relative z-50 shrink-0">
            <button
              ref={moreTriggerRef}
              type="button"
              aria-label={t("moreMenuLabel")}
              aria-haspopup="menu"
              aria-expanded={moreMenuOpen}
              onClick={(e) => {
                e.stopPropagation();
                setLangMenuOpen(false);
                if (!moreMenuOpen) {
                  updateMoreMenuPosition();
                  setMoreMenuOpen(true);
                } else {
                  setMoreMenuOpen(false);
                }
              }}
              className="relative z-50 pointer-events-auto inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md border border-zinc-200 bg-zinc-100 text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-200 hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none sm:h-9 sm:w-9 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-300 dark:hover:border-zinc-600 dark:hover:bg-zinc-900 dark:hover:text-white"
            >
              <MoreVertical
                aria-hidden="true"
                className="pointer-events-none h-4 w-4"
              />
            </button>
          </div>
        </div>
      </div>
    </header>
      {moreMenuOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={moreMenuPanelRef}
              role="menu"
              aria-label={t("moreMenuLabel")}
              style={{
                position: "fixed",
                top: `${moreMenuPos?.top ?? 64}px`,
                ...(moreMenuPos?.left !== undefined
                  ? { left: `${moreMenuPos.left}px` }
                  : { right: `${moreMenuPos?.right ?? 12}px` }),
              }}
              className="z-[9999] w-56 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-2xl ring-1 ring-black/10 dark:border-zinc-800 dark:bg-[#111113] dark:ring-black/60"
            >
              {hasCompareAccess ? (
                <Link
                  href="/guide"
                  role="menuitem"
                  onClick={() => setMoreMenuOpen(false)}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-medium text-zinc-800 transition-colors hover:bg-zinc-100 hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:text-zinc-100 dark:hover:bg-zinc-800/80 dark:hover:text-white"
                >
                  <GitCompare
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 text-[#9E7812] dark:text-[#D4AF37]"
                  />
                  <span className="truncate">{t("comparePastPresent")}</span>
                </Link>
              ) : pathname === "/" ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    scrollToProPlans();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-medium text-zinc-800 transition-colors hover:bg-zinc-100 hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:text-zinc-100 dark:hover:bg-zinc-800/80 dark:hover:text-white"
                >
                  <GitCompare
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 text-[#9E7812] dark:text-[#D4AF37]"
                  />
                  <span className="truncate">{t("comparePastPresent")}</span>
                </button>
              ) : (
                <a
                  href={`/${locale}#pro-plan-cards`}
                  role="menuitem"
                  onClick={() => setMoreMenuOpen(false)}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-medium text-zinc-800 transition-colors hover:bg-zinc-100 hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:text-zinc-100 dark:hover:bg-zinc-800/80 dark:hover:text-white"
                >
                  <GitCompare
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 text-[#9E7812] dark:text-[#D4AF37]"
                  />
                  <span className="truncate">{t("comparePastPresent")}</span>
                </a>
              )}

              <Link
                href="/privacy"
                role="menuitem"
                onClick={() => setMoreMenuOpen(false)}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:text-zinc-200 dark:hover:bg-zinc-800/80 dark:hover:text-white"
              >
                <Shield
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400"
                />
                <span>{t("privacy")}</span>
              </Link>

              <Link
                href="/terms"
                role="menuitem"
                onClick={() => setMoreMenuOpen(false)}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:text-zinc-200 dark:hover:bg-zinc-800/80 dark:hover:text-white"
              >
                <FileText
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400"
                />
                <span>{t("terms")}</span>
              </Link>

              <Link
                href="/about"
                role="menuitem"
                onClick={() => setMoreMenuOpen(false)}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:text-zinc-200 dark:hover:bg-zinc-800/80 dark:hover:text-white"
              >
                <Info
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400"
                />
                <span>{t("about")}</span>
              </Link>

              <Link
                href="/contact"
                role="menuitem"
                onClick={() => setMoreMenuOpen(false)}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:text-zinc-200 dark:hover:bg-zinc-800/80 dark:hover:text-white"
              >
                <Mail
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400"
                />
                <span>{t("contact")}</span>
              </Link>

              <div
                role="separator"
                className="my-1 h-px bg-zinc-200 dark:bg-zinc-800"
              />

              {effectiveEmail ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    void handleEffectiveSignOut();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-medium text-red-600 transition-colors hover:bg-red-500/10 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:text-red-400 dark:hover:bg-red-500/15"
                >
                  <LogOut aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <span>{t("signOut")}</span>
                </button>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    if (onOpenAuth) {
                      onOpenAuth();
                    } else {
                      setLocalAuthOpen(true);
                    }
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:text-zinc-200 dark:hover:bg-zinc-800/80 dark:hover:text-white"
                >
                  <LogIn
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400"
                  />
                  <span>{t("signIn")}</span>
                </button>
              )}
            </div>,
            document.body
          )
        : null}
      {!onOpenAuth ? (
        <AuthModal
          open={localAuthOpen}
          onClose={() => setLocalAuthOpen(false)}
          onAuthenticated={() => setLocalAuthOpen(false)}
        />
      ) : null}
    </>
  );
}
