import Image from "next/image";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

export function SiteFooter() {
  const t = useTranslations("footer");
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-zinc-200 bg-zinc-50 transition-colors dark:border-zinc-800/80 dark:bg-[#09090b]">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="flex flex-col justify-between gap-8 md:flex-row md:items-center">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#0B0C10] p-1 shadow-xs">
                <Image
                  src="/logo.png"
                  alt="FPR — Free PSL Ratings"
                  width={26}
                  height={26}
                  className="h-6 w-6 rounded-lg object-contain"
                />
              </span>
              <span
                translate="no"
                className="text-sm font-semibold text-zinc-950 dark:text-zinc-100"
              >
                Free PSL Ratings
              </span>
            </div>
            <p className="max-w-md text-xs text-zinc-600 dark:text-zinc-400">
              {t("tagline")}
            </p>
            <p className="text-xs">
              <a
                href="mailto:blackrose.devs@gmail.com?subject=%5BFPR%20Support%5D%20General%20Inquiry"
                className="font-mono text-zinc-700 underline decoration-zinc-300 underline-offset-4 transition-colors hover:text-[#9E7812] dark:text-zinc-300 dark:decoration-zinc-700 dark:hover:text-[#D4AF37]"
              >
                blackrose.devs@gmail.com
              </a>
            </p>
          </div>

          <nav
            aria-label="Footer"
            className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-zinc-600 dark:text-zinc-400"
          >
            <Link
              href="/about"
              className="transition-colors hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:hover:text-zinc-100"
            >
              {t("about")}
            </Link>
            <Link
              href="/privacy"
              className="transition-colors hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:hover:text-zinc-100"
            >
              {t("privacy")}
            </Link>
            <Link
              href="/terms"
              className="transition-colors hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:hover:text-zinc-100"
            >
              {t("terms")}
            </Link>
            <Link
              href="/refund-policy"
              className="transition-colors hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:hover:text-zinc-100"
            >
              {t("refund")}
            </Link>
            <Link
              href="/contact"
              className="transition-colors hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:hover:text-zinc-100"
            >
              {t("contact")}
            </Link>
            <Link
              href="/data-deletion"
              className="transition-colors hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:hover:text-zinc-100"
            >
              {t("deletion")}
            </Link>
          </nav>
        </div>

        <div className="mt-8 border-t border-zinc-200 pt-6 text-xs text-zinc-500 dark:border-zinc-900 dark:text-zinc-500">
          {t("copyright", { year })}
        </div>
      </div>
    </footer>
  );
}
