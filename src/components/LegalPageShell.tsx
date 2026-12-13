import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

interface LegalPageShellProps {
  eyebrow: string;
  heading: string;
  lead: string;
  children: ReactNode;
}

export function LegalPageShell({
  eyebrow,
  heading,
  lead,
  children,
}: LegalPageShellProps) {
  const t = useTranslations("pages");

  return (
    <div className="flex min-h-screen flex-col bg-[#f8fafc] text-zinc-950 transition-colors dark:bg-[#09090b] dark:text-zinc-50">
      <SiteHeader />

      <main id="main-content" className="flex-1 py-12 sm:py-16">
        <div className="mx-auto max-w-3xl px-4 sm:px-6">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs font-medium text-zinc-600 transition-colors hover:text-[#9E7812] focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:text-zinc-400 dark:hover:text-[#f5c451]"
          >
            <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
            <span>{t("backHome")}</span>
          </Link>

          <p className="mt-6 font-mono text-xs tracking-wider text-[#9E7812] uppercase dark:text-[#f5c451]">
            {eyebrow}
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-zinc-950 text-balance sm:text-4xl dark:text-zinc-50">
            {heading}
          </h1>
          <p className="mt-3 text-base text-zinc-600 dark:text-zinc-400">
            {lead}
          </p>

          <div className="mt-8 space-y-5 rounded-2xl border border-zinc-200 bg-white p-6 text-sm leading-relaxed text-zinc-700 shadow-xs sm:p-8 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-300 dark:shadow-none">
            {children}
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
