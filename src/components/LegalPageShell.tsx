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
    <div className="flex min-h-screen flex-col bg-[#09090b] text-zinc-50">
      <SiteHeader />

      <main id="main-content" className="flex-1 py-12 sm:py-16">
        <div className="mx-auto max-w-3xl px-4 sm:px-6">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs font-medium text-zinc-400 transition-colors hover:text-[#f5c451] focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
          >
            <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
            <span>{t("backHome")}</span>
          </Link>

          <p className="mt-6 font-mono text-xs tracking-wider text-[#f5c451] uppercase">
            {eyebrow}
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-zinc-50 text-balance sm:text-4xl">
            {heading}
          </h1>
          <p className="mt-3 text-base text-zinc-400">{lead}</p>

          <div className="mt-8 space-y-5 rounded-2xl border border-zinc-800 bg-[#111113] p-6 text-sm leading-relaxed text-zinc-300 sm:p-8">
            {children}
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
