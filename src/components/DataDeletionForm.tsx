"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { CheckCircle2, Loader2 } from "lucide-react";

export function DataDeletionForm() {
  const t = useTranslations("pages.deletion");
  const [email, setEmail] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/data-deletion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, reason }),
      });

      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Unable to submit request.");
      }
      setSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed.");
    } finally {
      setSubmitting(false);
    }
  };

  if (success) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-200"
      >
        <CheckCircle2 aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
        <p>{t("success")}</p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label
          htmlFor="deletion-email"
          className="mb-1.5 block text-xs font-medium text-zinc-300"
        >
          {t("emailLabel")}
        </label>
        <input
          id="deletion-email"
          name="email"
          type="email"
          required
          autoComplete="email"
          spellCheck={false}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t("emailPlaceholder")}
          className="h-10 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus-visible:border-[#f5c451] focus-visible:ring-1 focus-visible:ring-[#f5c451] focus-visible:outline-none"
        />
      </div>

      <div>
        <label
          htmlFor="deletion-reason"
          className="mb-1.5 block text-xs font-medium text-zinc-300"
        >
          {t("reasonLabel")}
        </label>
        <textarea
          id="deletion-reason"
          name="reason"
          rows={3}
          autoComplete="off"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={t("reasonPlaceholder")}
          className="w-full rounded-lg border border-zinc-800 bg-[#09090b] p-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus-visible:border-[#f5c451] focus-visible:ring-1 focus-visible:ring-[#f5c451] focus-visible:outline-none"
        />
      </div>

      {error ? (
        <p className="text-xs text-red-400" aria-live="polite">
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={submitting}
        className="inline-flex h-11 items-center gap-2 rounded-full bg-[#f5c451] px-6 text-sm font-semibold text-[#09090b] transition-colors hover:bg-[#e5b842] disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
      >
        {submitting ? (
          <>
            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
            <span>{t("submitting")}</span>
          </>
        ) : (
          <span>{t("submit")}</span>
        )}
      </button>
    </form>
  );
}
