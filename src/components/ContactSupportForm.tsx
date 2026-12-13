"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, Copy, ExternalLink, Mail } from "lucide-react";

type SupportTopicId =
  | "billing"
  | "bug"
  | "deletion"
  | "partnership"
  | "feedback";

const TOPIC_IDS: SupportTopicId[] = [
  "feedback",
  "billing",
  "bug",
  "deletion",
  "partnership",
];

const SUPPORT_EMAIL = "blackrose.devs@gmail.com";

export function ContactSupportForm({
  note,
  responseTime,
  emailLabel,
}: {
  note: string;
  responseTime: string;
  emailLabel: string;
}) {
  const t = useTranslations("pages.contact");
  const locale = useLocale();

  const [topic, setTopic] = useState<SupportTopicId>("feedback");
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [copiedEmail, setCopiedEmail] = useState(false);

  // Silently read signed-in email if authenticated to pre-fill the message body
  useEffect(() => {
    let active = true;
    fetch("/api/scans", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { user?: { email?: string | null } | null } | null) => {
        if (!active) return;
        const email = data?.user?.email?.trim();
        if (email) {
          setSignedInEmail(email);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const topicLabels: Record<SupportTopicId, string> = useMemo(
    () => ({
      billing: t("topics.billing"),
      bug: t("topics.bug"),
      deletion: t("topics.deletion"),
      partnership: t("topics.partnership"),
      feedback: t("topics.feedback"),
    }),
    [t]
  );

  const selectedTopicLabel = topicLabels[topic];

  const { gmailUrl, mailtoUrl } = useMemo(() => {
    const subject = `[FPR Support] ${selectedTopicLabel}`;
    const bodyLines = [
      `Topic: ${selectedTopicLabel}`,
      ...(signedInEmail ? [`Account Email: ${signedInEmail}`] : []),
      `Language / Locale: ${locale}`,
      "",
      "Message:",
      message.trim() || "(Write your details here...)",
    ];
    const encodedSubject = encodeURIComponent(subject);
    const encodedBody = encodeURIComponent(bodyLines.join("\n"));

    return {
      gmailUrl: `https://mail.google.com/mail/?view=cm&fs=1&to=${SUPPORT_EMAIL}&su=${encodedSubject}&body=${encodedBody}`,
      mailtoUrl: `mailto:${SUPPORT_EMAIL}?subject=${encodedSubject}&body=${encodedBody}`,
    };
  }, [selectedTopicLabel, signedInEmail, locale, message]);

  const fallbackMailto =
    "mailto:blackrose.devs@gmail.com?subject=%5BFPR%20Support%5D%20General%20Inquiry";

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText(SUPPORT_EMAIL);
      setCopiedEmail(true);
      window.setTimeout(() => setCopiedEmail(false), 2000);
    } catch {
      // Ignore clipboard unavailability
    }
  };

  return (
    <div className="space-y-6">
      {/* Direct Support Email Header + Pre-filled General Inquiry Fallback */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4 dark:border-white/10 dark:bg-[#09090b]">
        <div>
          <p className="font-mono text-xs text-zinc-500 uppercase dark:text-zinc-400">
            {emailLabel}
          </p>
          <a
            href={fallbackMailto}
            className="mt-1 inline-flex items-center gap-2 font-mono text-sm font-semibold text-[#8B670B] hover:underline sm:text-base dark:text-[#D4AF37]"
          >
            <Mail aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span>{SUPPORT_EMAIL}</span>
          </a>
        </div>

        <button
          type="button"
          onClick={handleCopyEmail}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-400 hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-zinc-700 dark:bg-[#111113] dark:text-zinc-200 dark:hover:border-zinc-500"
        >
          {copiedEmail ? (
            <>
              <Check aria-hidden="true" className="h-3.5 w-3.5 text-emerald-500" />
              <span>{t("copiedEmail")}</span>
            </>
          ) : (
            <>
              <Copy aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{t("copyEmail")}</span>
            </>
          )}
        </button>
      </div>

      {/* Topic Pills Selector */}
      <div>
        <p className="mb-2.5 block text-xs font-semibold tracking-wide text-zinc-700 uppercase dark:text-zinc-300">
          {t("selectTopicLabel")}
        </p>
        <div
          role="radiogroup"
          aria-label={t("selectTopicLabel")}
          className="flex flex-wrap gap-2"
        >
          {TOPIC_IDS.map((id) => {
            const active = topic === id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setTopic(id)}
                className={`rounded-full border px-3.5 py-2 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none ${
                  active
                    ? "border-[#D4AF37] bg-[#D4AF37] font-semibold text-[#0A0B0E]"
                    : "border-zinc-300 bg-zinc-50 text-zinc-700 hover:border-zinc-400 hover:bg-zinc-100 dark:border-white/10 dark:bg-[#09090b] dark:text-zinc-300 dark:hover:border-white/25 dark:hover:text-white"
                }`}
              >
                {topicLabels[id]}
              </button>
            );
          })}
        </div>
      </div>

      {/* Message Box */}
      <div>
        <label
          htmlFor="contact-message"
          className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300"
        >
          {t("messageLabel")}
        </label>
        <textarea
          id="contact-message"
          rows={4}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={t("messagePlaceholder")}
          className="w-full rounded-lg border border-zinc-300 bg-zinc-50 p-3 text-sm text-zinc-950 placeholder:text-zinc-400 focus-visible:border-[#D4AF37] focus-visible:ring-1 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-white/10 dark:bg-[#09090b] dark:text-zinc-100 dark:placeholder:text-zinc-500"
        />
      </div>

      {/* Primary Action: Pre-filled Gmail Compose + Secondary Default Mail App Link */}
      <div className="space-y-3">
        <div>
          <a
            href={gmailUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#D4AF37] px-6 text-sm font-semibold text-[#0A0B0E] transition-colors hover:bg-[#E5C158] focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none"
          >
            <ExternalLink aria-hidden="true" className="h-4 w-4" />
            <span>{t("sendViaGmail")}</span>
          </a>
        </div>

        <p className="text-xs text-zinc-600 dark:text-zinc-400">
          <a
            href={mailtoUrl}
            className="underline decoration-zinc-400 underline-offset-4 transition-colors hover:text-[#8B670B] dark:decoration-zinc-600 dark:hover:text-[#D4AF37]"
          >
            {t("orDefaultMailApp")}
          </a>
        </p>
      </div>

      <div className="space-y-1 border-t border-zinc-200 pt-4 text-xs dark:border-white/10">
        <p className="text-zinc-700 dark:text-zinc-300">{responseTime}</p>
        <p className="text-zinc-600 dark:text-zinc-400">{note}</p>
      </div>
    </div>
  );
}
