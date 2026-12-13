"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown } from "lucide-react";

export function SeoAndFaqSection() {
  const tGuide = useTranslations("seoGuide");
  const tFaq = useTranslations("faq");
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  const paragraphs = tGuide.raw("paragraphs") as string[];
  const faqItems = tFaq.raw("items") as Array<{ q: string; a: string }>;

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqItems.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.a,
      },
    })),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />

      <section
        id="psl-scale"
        className="scroll-mt-20 border-t border-zinc-200 py-16 sm:py-20 dark:border-zinc-800/80"
      >
        <div className="mx-auto max-w-4xl px-4 sm:px-6">
          <p className="font-mono text-xs tracking-wider text-[#9E7812] uppercase dark:text-[#f5c451]">
            PSL METHODOLOGY
          </p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-950 text-balance sm:text-3xl dark:text-zinc-50">
            {tGuide("title")}
          </h2>
          <div className="mt-6 space-y-5 text-sm leading-relaxed text-zinc-700 sm:text-base dark:text-zinc-300">
            {paragraphs.map((p, idx) => (
              <p key={idx}>{p}</p>
            ))}
          </div>
        </div>
      </section>

      <section
        id="faq"
        className="scroll-mt-20 border-t border-zinc-200 py-16 sm:py-20 dark:border-zinc-800/80"
      >
        <div className="mx-auto max-w-4xl px-4 sm:px-6">
          <p className="font-mono text-xs tracking-wider text-[#9E7812] uppercase dark:text-[#f5c451]">
            FAQ
          </p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-950 text-balance sm:text-3xl dark:text-zinc-50">
            {tFaq("title")}
          </h2>

          <div className="mt-8 divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-[#111113]">
            {faqItems.map((item, idx) => {
              const isOpen = openIndex === idx;
              return (
                <div key={idx} className="px-5 py-4 sm:px-6">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenIndex(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 text-start text-sm font-medium text-zinc-900 transition-colors hover:text-[#9E7812] focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none sm:text-base dark:text-zinc-100 dark:hover:text-[#f5c451]"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      aria-hidden="true"
                      className={`h-4 w-4 shrink-0 text-zinc-500 transition-transform duration-200 dark:text-zinc-400 ${
                        isOpen ? "rotate-180 text-[#9E7812] dark:text-[#f5c451]" : ""
                      }`}
                    />
                  </button>
                  {isOpen ? (
                    <p className="mt-3 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                      {item.a}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </>
  );
}
