import Image from "next/image";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

export function SiteFooter() {
  const t = useTranslations("footer");
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-zinc-800/80 bg-[#09090b]">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="flex flex-col justify-between gap-8 md:flex-row md:items-center">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <Image
                src="/logo.svg"
                alt="Free PSL Ratings"
                width={24}
                height={24}
                className="h-6 w-6"
              />
              <span translate="no" className="text-sm font-semibold text-zinc-100">
                Free PSL Ratings
              </span>
            </div>
            <p className="max-w-md text-xs text-zinc-400">{t("tagline")}</p>
          </div>

          <nav
            aria-label="Footer"
            className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-zinc-400"
          >
            <Link
              href="/about"
              className="transition-colors hover:text-zinc-100 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
            >
              {t("about")}
            </Link>
            <Link
              href="/privacy"
              className="transition-colors hover:text-zinc-100 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
            >
              {t("privacy")}
            </Link>
            <Link
              href="/terms"
              className="transition-colors hover:text-zinc-100 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
            >
              {t("terms")}
            </Link>
            <Link
              href="/refund-policy"
              className="transition-colors hover:text-zinc-100 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
            >
              {t("refund")}
            </Link>
            <Link
              href="/contact"
              className="transition-colors hover:text-zinc-100 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
            >
              {t("contact")}
            </Link>
            <Link
              href="/data-deletion"
              className="transition-colors hover:text-zinc-100 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
            >
              {t("deletion")}
            </Link>
          </nav>
        </div>

        <div className="mt-8 border-t border-zinc-900 pt-6 text-xs text-zinc-500">
          {t("copyright", { year })}
        </div>
      </div>
    </footer>
  );
}
