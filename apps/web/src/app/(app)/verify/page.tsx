"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import AuthCard, { Spinner } from "@/components/AuthCard";
import { resendVerification, verifyEmail } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { safeReturnPath } from "@/lib/return";

export default function VerifyPage() {
  const { t, rich } = useI18n();
  const { user, token, loading: authLoading, setAuth, logout } = useAuth();
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    if (!user || !token) router.push("/login");
    else if (user.email_verified) router.push(safeReturnPath() ?? "/dashboard");
  }, [authLoading, user, token, router]);

  if (authLoading || !user || !token || user.email_verified) {
    return <div className="min-h-screen bg-bg"><Spinner label={t("Loading…")} /></div>;
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    try {
      setAuth(token, await verifyEmail(token, code));
    } catch {
      setError(t("That code is not valid or has expired. Check it, or send a new one."));
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError("");
    setNotice("");
    try {
      await resendVerification(token);
      setNotice(t("A new code is on its way. Earlier codes no longer work."));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "";
      setError(msg.includes("less than a minute") ? t("A code was sent less than a minute ago. Wait a moment, then try again.") : t("The code could not be sent. Try again shortly."));
    }
  };

  return (
    <AuthCard>
      <h1 className="text-2xl font-extrabold tracking-tight">{t("Confirm your email")}</h1>
      <p className="mt-1 text-fg-2">
        {rich("We sent a 6-digit code to {email}. It expires in 15 minutes.", { email: <strong className="font-bold text-ink">{user.email}</strong> })}
      </p>
      <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
        {error && <p role="alert" className="notice-err">{error}</p>}
        {notice && <p role="status" className="text-sm font-semibold text-deep">{notice}</p>}
        <label className="field">
          {t("Code")}
          <input
            className="input text-center font-mono text-xl font-bold tracking-[0.4em]"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          />
        </label>
        <button type="submit" className="btn" disabled={busy || code.length !== 6}>
          {busy ? t("Checking…") : t("Confirm email")}
        </button>
      </form>
      <p className="mt-6 flex flex-wrap gap-x-4 gap-y-2 text-sm text-fg-2">
        <button type="button" className="font-bold text-deep underline" onClick={resend}>{t("Send a new code")}</button>
        <button type="button" className="font-bold text-deep underline" onClick={() => { logout(); router.push("/register"); }}>{t("Use a different email")}</button>
      </p>
      <p className="mt-4 text-[13px] text-fg-3">{t("An account that is not confirmed within 7 days is deleted.")}</p>
    </AuthCard>
  );
}
