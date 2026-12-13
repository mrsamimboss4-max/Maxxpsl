"use client";

import { useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Loader2, Mail, ShieldCheck, X } from "lucide-react";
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
  onAuthenticated,
  onBeforeOAuthRedirect,
}: AuthModalProps) {
  const t = useTranslations("auth");
  const locale = useLocale();

  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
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

  const handleSendOtp = async (e: FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError(t("notConfigured"));
      return;
    }
    setLoading(true);
    setError(null);

    const { error: otpErr } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: {
        shouldCreateUser: true,
      },
    });

    setLoading(false);
    if (otpErr) {
      setError(otpErr.message);
      return;
    }
    setOtpSent(true);
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError(t("notConfigured"));
      return;
    }
    setLoading(true);
    setError(null);

    const { error: verifyErr } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: otp.trim(),
      type: "email",
    });

    setLoading(false);
    if (verifyErr) {
      setError(verifyErr.message);
      return;
    }

    onAuthenticated();
    onClose();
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

          <div className="relative flex items-center py-1">
            <div className="grow border-t border-zinc-200 dark:border-zinc-800" />
            <span className="mx-3 shrink text-xs text-zinc-500">{t("orEmail")}</span>
            <div className="grow border-t border-zinc-200 dark:border-zinc-800" />
          </div>

          {!otpSent ? (
            <form onSubmit={handleSendOtp} className="space-y-3">
              <div>
                <label
                  htmlFor="auth-email-input"
                  className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  {t("emailLabel")}
                </label>
                <input
                  id="auth-email-input"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  spellCheck={false}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t("emailPlaceholder")}
                  className="h-10 w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 text-sm text-zinc-950 placeholder:text-zinc-400 focus-visible:border-[#D4AF37] focus-visible:ring-1 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-zinc-800 dark:bg-[#09090b] dark:text-zinc-100 dark:placeholder:text-zinc-500"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-zinc-300 bg-zinc-100 px-4 text-sm font-medium text-zinc-900 transition-colors hover:border-zinc-400 hover:bg-zinc-200 disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:border-zinc-500 dark:hover:bg-zinc-800"
              >
                <Mail aria-hidden="true" className="h-4 w-4" />
                <span>{t("sendOtp")}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-3">
              <p className="text-xs text-emerald-700 dark:text-emerald-400" aria-live="polite">
                {t("otpSent")}
              </p>
              <div>
                <label
                  htmlFor="auth-otp-input"
                  className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  {t("otpLabel")}
                </label>
                <input
                  id="auth-otp-input"
                  name="otp"
                  type="text"
                  inputMode="numeric"
                  required
                  autoComplete="one-time-code"
                  spellCheck={false}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  placeholder={t("otpPlaceholder")}
                  className="h-10 w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 font-mono text-sm tracking-widest text-zinc-950 placeholder:text-zinc-400 focus-visible:border-[#D4AF37] focus-visible:ring-1 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-zinc-800 dark:bg-[#09090b] dark:text-zinc-100 dark:placeholder:text-zinc-500"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#D4AF37] px-4 text-sm font-semibold text-[#09090b] transition-colors hover:bg-[#E5C158] disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
              >
                {t("verifyOtp")}
              </button>
            </form>
          )}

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
