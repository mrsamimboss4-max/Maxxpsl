"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Loader2, ShieldCheck, X } from "lucide-react";
import {
  getSupabaseBrowserClient,
  isSupabaseConfigured,
} from "@/lib/supabase/client";

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: () => void;
  onBeforeOAuthRedirect?: () => void;
}

export function AuthModal({
  open,
  onClose,
  onBeforeOAuthRedirect,
}: AuthModalProps) {
  const t = useTranslations("auth");
  const locale = useLocale();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const configured = isSupabaseConfigured();

  const handleGoogleSignIn = async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError(t("notConfigured"));
      return;
    }
    setLoading(true);
    setError(null);

    onBeforeOAuthRedirect?.();

    const redirectTo = `${window.location.origin}/api/auth/callback?next=/${locale}`;
    const { error: oauthErr } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo },
    });

    if (oauthErr) {
      setError(oauthErr.message);
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm overscroll-contain"
    >
      <div className="relative w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-[#111113]">
        <button
          type="button"
          onClick={onClose}
          aria-label={t("close")}
          className="absolute top-4 right-4 rounded-md p-1.5 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
        >
          <X aria-hidden="true" className="h-4 w-4" />
        </button>

        <div className="mb-5 flex items-center gap-2 font-mono text-xs text-[#9E7812] dark:text-[#D4AF37]">
          <ShieldCheck aria-hidden="true" className="h-4 w-4" />
          <span>{t("secureEyebrow")}</span>
        </div>

        <h2
          id="auth-modal-title"
          className="text-xl font-semibold tracking-tight text-zinc-950 text-balance dark:text-zinc-50"
        >
          {t("modalTitle")}
        </h2>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
          {t("modalSubtitle")}
        </p>

        {!configured ? (
          <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:border-amber-500/30 dark:text-amber-200">
            {t("notConfigured")}
          </div>
        ) : null}

        <div className="mt-6 space-y-4">
          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleSignIn}
            className="flex h-11 w-full items-center justify-center gap-2.5 rounded-full bg-zinc-900 px-5 text-sm font-medium text-white transition-colors hover:bg-zinc-800 disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:bg-[#fafafa] dark:text-[#09090b] dark:hover:bg-zinc-200"
          >
            {loading ? (
              <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
            ) : null}
            <span>{t("continueGoogle")}</span>
          </button>

          {error ? (
            <p className="text-xs text-red-400" aria-live="polite">
              {error}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
