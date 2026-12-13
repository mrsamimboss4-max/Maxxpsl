"use client";

import { useTranslations } from "next-intl";
import {
  PSL_TIERS,
  getTierBarGradient,
  pslToTenScale,
} from "@/lib/psl-engine";
import type { PslTierKey } from "@/types/psl";

interface TierListSectionProps {
  activeTierKey?: PslTierKey | null;
}

export function TierListSection({ activeTierKey }: TierListSectionProps) {
  const t = useTranslations("tierList");

  return (
    <section
      id="tier-list"
      className="scroll-mt-20 border-t border-zinc-200 py-14 sm:py-16 dark:border-zinc-800/80"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-xs tracking-wider text-[#9E7812] uppercase dark:text-[#f5c451]">
              BELL-CURVE DISTRIBUTION · 0–10 &amp; 0–100% INDEX
            </p>
            <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-zinc-950 text-balance sm:text-3xl dark:text-zinc-50">
              {t("title")}
            </h2>
          </div>
          <p className="max-w-md text-sm text-zinc-600 dark:text-zinc-400">
            {t("subtitle")}
          </p>
        </div>

        <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PSL_TIERS.map((tier) => {
            const isActive = activeTierKey === tier.key;
            const tierName = t(`tiers.${tier.key}.name`);
            const tierDesc = t(`tiers.${tier.key}.desc`);
            const isBaselineRow = tier.key === "very_low";
            const [gradStart, gradEnd] = getTierBarGradient(tier.key);

            return (
              <div
                key={tier.key}
                className={`relative flex flex-col justify-between rounded-2xl border p-5 transition-colors ${
                  isBaselineRow ? "sm:col-span-2 lg:col-span-3" : ""
                } ${
                  isActive
                    ? "border-[#D4AF37] bg-gradient-to-br from-[#D4AF37]/15 via-white to-white shadow-[0_0_28px_-12px_rgba(212,175,55,0.4)] dark:border-[#f5c451] dark:from-[#f5c451]/15 dark:via-[#111113] dark:to-[#111113]"
                    : "border-zinc-200 bg-white hover:border-zinc-300 dark:border-zinc-800 dark:bg-[#111113] dark:hover:border-zinc-700"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-zinc-100 px-2.5 py-0.5 font-mono text-xs font-semibold text-zinc-900 uppercase tabular-nums dark:border-zinc-800 dark:bg-white/[0.04] dark:text-zinc-100">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: tier.accentHex }}
                      />
                      {tier.tenRangeLabel} / 10 · {tier.percentRangeLabel}
                    </span>

                    {isActive ? (
                      <span className="rounded-full bg-[#D4AF37] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#09090b] uppercase">
                        {t("yourTier")}
                      </span>
                    ) : (
                      <span className="font-mono text-[11px] text-zinc-500">
                        {tier.rarityLabel}
                      </span>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-lg font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
                      {tierName}
                    </h3>
                  </div>

                  <p className="mt-1.5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                    {tierDesc}
                  </p>
                </div>

                <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-white/10">
                  <div
                    className="h-full rounded-full transition-all duration-700 ease-out"
                    style={{
                      width: `${Math.min(100, (pslToTenScale(tier.maxScore) / 10) * 100)}%`,
                      backgroundImage: `linear-gradient(90deg, ${gradStart}, ${gradEnd})`,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
