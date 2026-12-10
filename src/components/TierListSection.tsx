"use client";

import { useTranslations } from "next-intl";
import {
  PSL_TIERS,
  pslToPercentIndex,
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
      className="scroll-mt-20 border-t border-zinc-800/80 py-14 sm:py-16"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-xs tracking-wider text-[#f5c451] uppercase">
              BELL-CURVE DISTRIBUTION · 1–10 &amp; 0–100% INDEX
            </p>
            <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-zinc-50 text-balance sm:text-3xl">
              {t("title")}
            </h2>
          </div>
          <p className="max-w-md text-sm text-zinc-400">{t("subtitle")}</p>
        </div>

        <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PSL_TIERS.map((tier) => {
            const isActive = activeTierKey === tier.key;
            const tierName = t(`tiers.${tier.key}.name`);
            const tierDesc = t(`tiers.${tier.key}.desc`);

            const minTen = pslToTenScale(tier.minScore).toFixed(1);
            const maxTen = pslToTenScale(tier.maxScore).toFixed(1);
            const minPct = pslToPercentIndex(tier.minScore);
            const maxPct = pslToPercentIndex(tier.maxScore);
            const pslRange = `${tier.minScore.toFixed(2)}–${tier.maxScore.toFixed(2)}`;

            return (
              <div
                key={tier.key}
                className={`relative flex flex-col justify-between rounded-2xl border p-5 transition-colors ${
                  isActive
                    ? "border-[#f5c451] bg-gradient-to-br from-[#f5c451]/15 via-[#111113] to-[#111113] shadow-[0_0_32px_-12px_rgba(245,196,81,0.45)]"
                    : "border-zinc-800 bg-[#111113] hover:border-zinc-700"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tabular-nums"
                      style={{ color: tier.accentHex }}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: tier.accentHex }}
                      />
                      {minTen}–{maxTen} / 10 · {minPct}–{maxPct}%
                    </span>

                    {isActive ? (
                      <span className="rounded-full bg-[#f5c451] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#09090b] uppercase">
                        {t("yourTier")}
                      </span>
                    ) : (
                      <span className="font-mono text-[11px] text-zinc-500">
                        {tier.rarityLabel}
                      </span>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-lg font-semibold tracking-tight text-zinc-50">
                      {tierName}
                    </h3>
                    <span className="rounded-md border border-zinc-800 bg-[#09090b] px-2 py-0.5 font-mono text-[11px] text-zinc-400 tabular-nums">
                      PSL {pslRange}
                    </span>
                  </div>

                  <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">
                    {tierDesc}
                  </p>
                </div>

                <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, (pslToTenScale(tier.maxScore) / 10) * 100)}%`,
                      backgroundColor: tier.accentHex,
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
